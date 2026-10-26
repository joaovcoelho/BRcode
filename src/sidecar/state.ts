/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Extension state (context.globalState / workspaceState): the vendor MainThreadStorage and
// ExtensionStorageService over the vendor Storage, persisted by the sidecar as one JSON file per
// scope, so state survives host and app restarts:
//   application + profile -> <stateDir>/globalStorage/state.json
//   workspace             -> <stateDir>/workspaceStorage/<sha256(posixRoot), 16 hex>/state.json
// Each change is on disk before the call returns: the app stops the sidecar with SIGKILL.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {Event} from '../../vendor/vscode/src/vs/base/common/event.js';
import {type IStorage, type IStorageDatabase, type IUpdateRequest, Storage, StorageHint} from '../../vendor/vscode/src/vs/base/parts/storage/common/storage.js';
import {ExtensionStorageService, IExtensionStorageService} from '../../vendor/vscode/src/vs/platform/extensionManagement/common/extensionStorage.js';
import {SyncDescriptor} from '../../vendor/vscode/src/vs/platform/instantiation/common/descriptors.js';
import {InstantiationService} from '../../vendor/vscode/src/vs/platform/instantiation/common/instantiationService.js';
import {ServiceCollection} from '../../vendor/vscode/src/vs/platform/instantiation/common/serviceCollection.js';
import {ILogService, NullLogService} from '../../vendor/vscode/src/vs/platform/log/common/log.js';
import {IProductService} from '../../vendor/vscode/src/vs/platform/product/common/productService.js';
import {AbstractStorageService, IStorageService, StorageScope, WillSaveStateReason} from '../../vendor/vscode/src/vs/platform/storage/common/storage.js';
import {MainThreadStorage} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadStorage.js';
import type {IExtHostContext} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extHostCustomers.js';

/**
 * The whole key/value map as one JSON object, rewritten atomically (tmp + fsync + rename) on each
 * flush. A failed write is logged and kept in memory; the next write or close() retries it.
 */
class JsonFileDatabase implements IStorageDatabase {
  readonly onDidChangeItemsExternal = Event.None;
  private items = new Map<string, string>();
  private unsaved = false;

  constructor(private readonly file: string, private readonly log: (text: string) => void) {}

  async getItems(): Promise<Map<string, string>> {
    let text: string;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return new Map();
      }
      throw err; // EACCES, EIO: starting empty would overwrite good state on the next write
    }
    try {
      this.items = new Map(Object.entries(JSON.parse(text)));
    } catch (err) {
      fs.renameSync(this.file, `${this.file}.bad`);
      this.log(`extension state: ${this.file} is not valid JSON (${String(err)}); moved to state.json.bad, starting empty`);
    }
    return new Map(this.items);
  }

  async updateItems(request: IUpdateRequest): Promise<void> {
    request.insert?.forEach((value, key) => this.items.set(key, value));
    request.delete?.forEach(key => this.items.delete(key));
    this.write();
  }

  async optimize(): Promise<void> {}

  async close(): Promise<void> {
    if (this.unsaved) {
      this.write();
    }
  }

  // ponytail: rewrites the whole file per change; ExtensionStorageService warns above 512 KB per extension.
  private write(): void {
    const tmp = `${this.file}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.file), {recursive: true});
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeSync(fd, JSON.stringify(Object.fromEntries(this.items)));
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, this.file);
      this.unsaved = false;
    } catch (err) {
      this.unsaved = true;
      fs.rmSync(tmp, {force: true});
      this.log(`extension state: writing ${this.file} failed (${String(err)}); kept in memory`);
    }
  }
}

/** One host, one workspace, the default profile: no profile or workspace switch. */
class FileStorageService extends AbstractStorageService {
  private readonly global: Storage;
  private readonly workspace: Storage;

  constructor(private readonly globalFile: string, private readonly workspaceFile: string, log: (text: string) => void) {
    super();
    // STORAGE_IN_MEMORY only skips the vendor 100 ms flush delay: each set() writes the file at once.
    const options = {hint: StorageHint.STORAGE_IN_MEMORY};
    this.global = this._register(new Storage(new JsonFileDatabase(globalFile, log), options));
    this.workspace = this._register(new Storage(new JsonFileDatabase(workspaceFile, log), options));
    this._register(this.global.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.PROFILE, e)));
    this._register(this.workspace.onDidChangeStorage(e => this.emitDidChangeValue(StorageScope.WORKSPACE, e)));
  }

  protected async doInitialize(): Promise<void> {
    await Promise.all([this.global.init(), this.workspace.init()]);
  }

  protected getStorage(scope: StorageScope): IStorage {
    return scope === StorageScope.WORKSPACE ? this.workspace : this.global;
  }

  protected getLogDetails(scope: StorageScope): string {
    return scope === StorageScope.WORKSPACE ? this.workspaceFile : this.globalFile;
  }

  protected async switchToProfile(): Promise<void> {}

  protected async switchToWorkspace(): Promise<void> {}

  hasScope(): boolean {
    return false;
  }

  /** Writes what is pending and closes both files; call before the process exits. */
  async close(): Promise<void> {
    this.stopFlushWhenIdle();
    this.emitWillSaveState(WillSaveStateReason.SHUTDOWN);
    await Promise.all([this.global.close(), this.workspace.close()]);
  }
}

export type ExtensionStorage = Awaited<ReturnType<typeof createStorage>>;

/**
 * Loads both state files (rejects when one cannot be read); createMainThread is the
 * MainContext.MainThreadStorage actor. The workspace key is a hash of the full root, so two
 * folders with the same name keep separate state.
 */
export async function createStorage(stateDir: string, posixRoot: string, log: (text: string) => void) {
  const workspaceKey = crypto.createHash('sha256').update(posixRoot).digest('hex').slice(0, 16);
  const storage = new FileStorageService(
    path.join(stateDir, 'globalStorage', 'state.json'),
    path.join(stateDir, 'workspaceStorage', workspaceKey, 'state.json'),
    log,
  );
  await storage.initialize();
  const services = new ServiceCollection(
    [IStorageService, storage],
    [ILogService, new NullLogService()],
    [IProductService, {_serviceBrand: undefined}],
    [IExtensionStorageService, new SyncDescriptor(ExtensionStorageService)],
  );
  const instantiation = new InstantiationService(services);
  return {
    storage,
    createMainThread: (context: IExtHostContext) => instantiation.createInstance(MainThreadStorage, context),
  };
}
