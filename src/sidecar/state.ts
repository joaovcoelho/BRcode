/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Extension state (context.globalState / workspaceState): the vendor MainThreadStorage and
// ExtensionStorageService over the vendor Storage, persisted by the sidecar as one JSON file per
// scope, so state survives host and app restarts:
//   application + profile -> <stateDir>/globalStorage/state.json
//   workspace             -> <stateDir>/workspaceStorage/<workspaceId>/state.json

import * as fs from 'fs';
import * as path from 'path';
import {Event} from '../../vendor/vscode/src/vs/base/common/event.js';
import {type IStorage, type IStorageDatabase, type IUpdateRequest, Storage} from '../../vendor/vscode/src/vs/base/parts/storage/common/storage.js';
import {ExtensionStorageService, IExtensionStorageService} from '../../vendor/vscode/src/vs/platform/extensionManagement/common/extensionStorage.js';
import {SyncDescriptor} from '../../vendor/vscode/src/vs/platform/instantiation/common/descriptors.js';
import {InstantiationService} from '../../vendor/vscode/src/vs/platform/instantiation/common/instantiationService.js';
import {ServiceCollection} from '../../vendor/vscode/src/vs/platform/instantiation/common/serviceCollection.js';
import {ILogService, NullLogService} from '../../vendor/vscode/src/vs/platform/log/common/log.js';
import {IProductService} from '../../vendor/vscode/src/vs/platform/product/common/productService.js';
import {AbstractStorageService, IStorageService, StorageScope, WillSaveStateReason} from '../../vendor/vscode/src/vs/platform/storage/common/storage.js';
import {MainThreadStorage} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadStorage.js';
import type {IExtHostContext} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extHostCustomers.js';

/** The whole key/value map as one JSON object, rewritten atomically (tmp + rename) on each flush. */
class JsonFileDatabase implements IStorageDatabase {
  readonly onDidChangeItemsExternal = Event.None;
  private items = new Map<string, string>();

  constructor(private readonly file: string) {}

  async getItems(): Promise<Map<string, string>> {
    try {
      this.items = new Map(Object.entries(JSON.parse(fs.readFileSync(this.file, 'utf8'))));
    } catch {
      // ponytail: a missing or unreadable file starts empty; the atomic write keeps it from tearing.
    }
    return new Map(this.items);
  }

  async updateItems(request: IUpdateRequest): Promise<void> {
    request.insert?.forEach((value, key) => this.items.set(key, value));
    request.delete?.forEach(key => this.items.delete(key));
    fs.mkdirSync(path.dirname(this.file), {recursive: true});
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.items)));
    fs.renameSync(tmp, this.file);
  }

  async optimize(): Promise<void> {}

  async close(): Promise<void> {}
}

/** One host, one workspace, the default profile: no profile or workspace switch. */
class FileStorageService extends AbstractStorageService {
  private readonly global: Storage;
  private readonly workspace: Storage;

  constructor(private readonly globalFile: string, private readonly workspaceFile: string) {
    super();
    this.global = this._register(new Storage(new JsonFileDatabase(globalFile)));
    this.workspace = this._register(new Storage(new JsonFileDatabase(workspaceFile)));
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

/** Loads both state files; createMainThread is the MainContext.MainThreadStorage actor. */
export async function createStorage(stateDir: string, workspaceId: string) {
  const storage = new FileStorageService(
    path.join(stateDir, 'globalStorage', 'state.json'),
    path.join(stateDir, 'workspaceStorage', workspaceId, 'state.json'),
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
