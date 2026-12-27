/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The one vendor InstantiationService of the sidecar. Every adopted MainThread* class is created
// through it, so they share one FileService, one storage and one command service.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {type IStorage, type IStorageDatabase, type IUpdateRequest, Storage, StorageHint} from '../../vendor/vscode/src/vs/base/parts/storage/common/storage.js';
import {Emitter, Event} from '../../vendor/vscode/src/vs/base/common/event.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {Schemas} from '../../vendor/vscode/src/vs/base/common/network.js';
import {CommandService} from '../../vendor/vscode/src/vs/workbench/services/commands/common/commandService.js';
import {ICommandService} from '../../vendor/vscode/src/vs/platform/commands/common/commands.js';
import {IClipboardService} from '../../vendor/vscode/src/vs/platform/clipboard/common/clipboardService.js';
import {IConfigurationService} from '../../vendor/vscode/src/vs/platform/configuration/common/configuration.js';
import {IEnvironmentService} from '../../vendor/vscode/src/vs/platform/environment/common/environment.js';
import {ExtensionStorageService, IExtensionStorageService} from '../../vendor/vscode/src/vs/platform/extensionManagement/common/extensionStorage.js';
import {FileService} from '../../vendor/vscode/src/vs/platform/files/common/fileService.js';
import {IFileService} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {SyncDescriptor} from '../../vendor/vscode/src/vs/platform/instantiation/common/descriptors.js';
import {InstantiationService} from '../../vendor/vscode/src/vs/platform/instantiation/common/instantiationService.js';
import {ServiceCollection} from '../../vendor/vscode/src/vs/platform/instantiation/common/serviceCollection.js';
import {ILogService, NullLogService} from '../../vendor/vscode/src/vs/platform/log/common/log.js';
import {IOpenerService} from '../../vendor/vscode/src/vs/platform/opener/common/opener.js';
import {IProductService} from '../../vendor/vscode/src/vs/platform/product/common/productService.js';
import {IWorkspaceContextService, WorkbenchState} from '../../vendor/vscode/src/vs/platform/workspace/common/workspace.js';
import {ISecretStorageService} from '../../vendor/vscode/src/vs/platform/secrets/common/secrets.js';
import {AbstractStorageService, IStorageService, StorageScope, WillSaveStateReason} from '../../vendor/vscode/src/vs/platform/storage/common/storage.js';
import {ITelemetryService} from '../../vendor/vscode/src/vs/platform/telemetry/common/telemetry.js';
import {NullTelemetryService} from '../../vendor/vscode/src/vs/platform/telemetry/common/telemetryUtils.js';
import {IUriIdentityService} from '../../vendor/vscode/src/vs/platform/uriIdentity/common/uriIdentity.js';
import {UriIdentityService} from '../../vendor/vscode/src/vs/platform/uriIdentity/common/uriIdentityService.js';
import {IBrowserWorkbenchEnvironmentService} from '../../vendor/vscode/src/vs/workbench/services/environment/browser/environmentService.js';
import {IHostService} from '../../vendor/vscode/src/vs/workbench/services/host/browser/host.js';
import {IUserActivityService} from '../../vendor/vscode/src/vs/workbench/services/userActivity/common/userActivityService.js';
import {IDialogService} from '../../vendor/vscode/src/vs/platform/dialogs/common/dialogs.js';
import {INotificationService} from '../../vendor/vscode/src/vs/platform/notification/common/notification.js';
import {IProgressService} from '../../vendor/vscode/src/vs/platform/progress/common/progress.js';
import {IExtensionService} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extensions.js';
import {IUndoRedoService} from '../../vendor/vscode/src/vs/platform/undoRedo/common/undoRedo.js';
import {UndoRedoService} from '../../vendor/vscode/src/vs/platform/undoRedo/common/undoRedoService.js';
import {IBulkEditService} from '../../vendor/vscode/src/vs/editor/browser/services/bulkEditService.js';
import {IWorkingCopyFileService, WorkingCopyFileService} from '../../vendor/vscode/src/vs/workbench/services/workingCopy/common/workingCopyFileService.js';
import {IWorkingCopyService, WorkingCopyService} from '../../vendor/vscode/src/vs/workbench/services/workingCopy/common/workingCopyService.js';
import {IUserDataProfilesService} from '../../vendor/vscode/src/vs/platform/userDataProfile/common/userDataProfile.js';
import {ILanguageService} from '../../vendor/vscode/src/vs/editor/common/languages/language.js';
import {ILanguageConfigurationService, LanguageConfigurationService} from '../../vendor/vscode/src/vs/editor/common/languages/languageConfigurationRegistry.js';
import {LanguageService} from '../../vendor/vscode/src/vs/editor/common/services/languageService.js';
import {ITreeSitterLibraryService} from '../../vendor/vscode/src/vs/editor/common/services/treeSitter/treeSitterLibraryService.js';
import {ITextModelService} from '../../vendor/vscode/src/vs/editor/common/services/resolverService.js';
import {ConfigurationEditing} from '../../vendor/vscode/src/vs/workbench/services/configuration/common/configurationEditing.js';
import {IFilesConfigurationService} from '../../vendor/vscode/src/vs/workbench/services/filesConfiguration/common/filesConfigurationService.js';
import {ITextFileService} from '../../vendor/vscode/src/vs/workbench/services/textfile/common/textfiles.js';
import {IUserDataProfileService} from '../../vendor/vscode/src/vs/workbench/services/userDataProfile/common/userDataProfile.js';
import {IEditorService} from '../../vendor/vscode/src/vs/workbench/services/editor/common/editorService.js';
import {IPreferencesService} from '../../vendor/vscode/src/vs/workbench/services/preferences/common/preferences.js';
import {ILabelService} from '../../vendor/vscode/src/vs/platform/label/common/label.js';
import {IQuickInputService} from '../../vendor/vscode/src/vs/platform/quickinput/common/quickInput.js';
import {IModelService} from '../../vendor/vscode/src/vs/editor/common/services/model.js';
import {ModelService} from '../../vendor/vscode/src/vs/editor/common/services/modelService.js';
import {ITextResourcePropertiesService} from '../../vendor/vscode/src/vs/editor/common/services/textResourceConfiguration.js';
import {ICustomEditorLabelService, CustomEditorLabelService} from '../../vendor/vscode/src/vs/workbench/services/editor/common/customEditorLabelService.js';
import {LabelService} from '../../vendor/vscode/src/vs/workbench/services/label/common/labelService.js';
import {ILifecycleService} from '../../vendor/vscode/src/vs/workbench/services/lifecycle/common/lifecycle.js';
import {IPathService} from '../../vendor/vscode/src/vs/workbench/services/path/common/pathService.js';
import {IRemoteAgentService} from '../../vendor/vscode/src/vs/workbench/services/remote/common/remoteAgentService.js';
import {BulkEditAdapter} from './bulkEdits.js';
import {callerOf} from './quickInput.js';
import {SettingsConfigurationService} from './configuration.js';
import {NodeJSRecursiveDiskFileSystemProvider} from './fileWatcher.js';
import {SettingsTextFiles, createSettingsModel, singleFolderWorkspace} from './hostServices.js';
import {DialogAdapter, NotificationAdapter, ProgressAdapter, QuickInputAdapter} from './hostServices.js';
import {remember} from './uris.js';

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
export class FileStorageService extends AbstractStorageService {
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

  async close(): Promise<void> {
    this.stopFlushWhenIdle();
    this.emitWillSaveState(WillSaveStateReason.SHUTDOWN);
    await Promise.all([this.global.close(), this.workspace.close()]);
  }
}

export type HostAsk = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;

export interface ServiceOptions {
  stateDir: string;
  posixRoot: string;
  /** Adapters reach the app through it (secrets, openExternal, messages, progress). */
  ask: HostAsk;
  log: (text: string) => void;
  /** Sends an activation event to the extension host; read when the first command runs. */
  activateByEvent?: (event: string) => Promise<void>;
  /** Extensions that may hold secrets: the app lists keys per extension, the vendor class wants them all. */
  extensionIds?: () => string[];
  /** Display name of an extension id, for the quick input card. */
  extensionName?: (id: string) => string | undefined;
  /** A workspace edit wrote this file on disk: the mirrored document, if any, must follow. */
  diskChanged?: (uri: string, text: string) => void;
  mirroredText?: (uri: string) => string | undefined;
}

const ASK_TIMEOUT_MS = 10_000;

/** Only what CommandService, MainThreadCommands and MainThreadMessageService call. The sidecar has no extension scan of its own: the host already runs. */
class ExtensionServiceAdapter {
  declare readonly _serviceBrand: undefined;

  readonly onDidChangeExtensions = Event.None;
  private readonly done = new Set<string>();

  constructor(private readonly activate: (event: string) => Promise<void>) {}

  async activateByEvent(event: string): Promise<void> {
    await this.activate(event);
    this.done.add(event);
  }

  activationEventIsDone(event: string): boolean {
    return this.done.has(event);
  }

  whenInstalledExtensionsRegistered(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

/** Keys are the vendor's JSON `{extensionId, key}`; the app still receives plain fields. */
class SecretStorageAdapter {
  declare readonly _serviceBrand: undefined;
  readonly type = 'persisted';
  private readonly changed = new Emitter<string>();
  readonly onDidChangeSecret = this.changed.event;

  constructor(
    private readonly ask: HostAsk,
    private readonly extensionIds: () => string[],
  ) {}

  async get(fullKey: string): Promise<string | undefined> {
    return ((await this.ask('secretGet', JSON.parse(fullKey), ASK_TIMEOUT_MS)) as string | null) ?? undefined;
  }

  async set(fullKey: string, value: string): Promise<void> {
    await this.ask('secretSet', {...JSON.parse(fullKey), value}, ASK_TIMEOUT_MS);
    this.changed.fire(fullKey);
  }

  async delete(fullKey: string): Promise<void> {
    await this.ask('secretDelete', JSON.parse(fullKey), ASK_TIMEOUT_MS);
    this.changed.fire(fullKey);
  }

  // Concurrent $getKeys calls (one per extension at start-up) share one round of asks.
  private pendingKeys?: Promise<string[]>;

  keys(): Promise<string[]> {
    this.pendingKeys ??= this.loadKeys().finally(() => (this.pendingKeys = undefined));
    return this.pendingKeys;
  }

  private async loadKeys(): Promise<string[]> {
    const perExtension = await Promise.all(
      this.extensionIds().map(async extensionId => {
        const keys = await this.ask('secretKeys', {extensionId}, ASK_TIMEOUT_MS);
        return (Array.isArray(keys) ? keys : []).map(key => JSON.stringify({extensionId, key}));
      }),
    );
    return perExtension.flat();
  }
}

/** The app is always in front of the user and opens links itself (src/host/app.ts openExternal). */
class HostServiceAdapter {
  declare readonly _serviceBrand: undefined;
  readonly hasFocus = true;
  readonly onDidChangeFocus = Event.None;
  readonly onDidChangeActiveWindow = Event.None;
  getNativeWindowHandle(): Promise<undefined> {
    return Promise.resolve(undefined);
  }
}

/** Only MainThreadClipboard's two calls reach the app; the rest of IClipboardService has no caller in the sidecar. */
class ClipboardAdapter {
  declare readonly _serviceBrand: undefined;

  constructor(private readonly ask: HostAsk) {}

  async readText(): Promise<string> {
    const text = await this.ask('clipboardRead', undefined, ASK_TIMEOUT_MS);
    return typeof text === 'string' ? text : '';
  }

  async writeText(text: string): Promise<void> {
    await this.ask('clipboardWrite', text, ASK_TIMEOUT_MS);
  }

  triggerPaste(): undefined {
    return undefined;
  }

  async readFindText(): Promise<string> {
    return '';
  }

  async writeFindText(): Promise<void> {}

  async writeResources(): Promise<void> {}

  async readResources(): Promise<URI[]> {
    return [];
  }

  async hasResources(): Promise<boolean> {
    return false;
  }

  async readImage(): Promise<Uint8Array> {
    return new Uint8Array();
  }
}

class UserActivityAdapter {
  declare readonly _serviceBrand: undefined;
  readonly isActive = true;
  readonly onDidChangeIsActive = Event.None;
}

/** Only external opens: MainThreadWindow always passes openExternal. The text is what vendor OpenerService hands the browser. */
class OpenerAdapter {
  declare readonly _serviceBrand: undefined;

  constructor(
    private readonly ask: HostAsk,
    private readonly log: (text: string) => void,
  ) {}

  async open(target: URI | string): Promise<boolean> {
    const href = typeof target === 'string' ? target : encodeURI(target.toString(true));
    try {
      await this.ask('openExternal', href, ASK_TIMEOUT_MS);
      return true;
    } catch (err) {
      this.log(`openExternal failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  // Extensions pass their own callback uri (env.uriScheme) through it.
  async resolveExternalUri(uri: URI) {
    const query = remember(uri);
    return {resolved: query ? uri.with({query}) : uri, dispose() {}};
  }
}

/** The workspace key is a hash of the full root, so two folders with the same name keep separate state. */
export function createServices({stateDir, posixRoot, ask, log, activateByEvent = () => Promise.resolve(), extensionIds = () => [], extensionName, diskChanged = () => {}, mirroredText}: ServiceOptions) {
  const workspaceKey = crypto.createHash('sha256').update(posixRoot).digest('hex').slice(0, 16);
  const storage = new FileStorageService(
    path.join(stateDir, 'globalStorage', 'state.json'),
    path.join(stateDir, 'workspaceStorage', workspaceKey, 'state.json'),
    log,
  );
  const logService = new NullLogService();
  const files = new FileService(logService);
  files.registerProvider(Schemas.file, new NodeJSRecursiveDiskFileSystemProvider(logService));
  const userSettings = URI.file(path.join(stateDir, 'User', 'settings.json'));
  const workspace = singleFolderWorkspace(URI.file(posixRoot));
  const configuration = new SettingsConfigurationService(
    userSettings,
    workspace.folders[0].toResource('.vscode/settings.json'),
    files,
    logService,
  );
  const quickInput = new QuickInputAdapter(ask, callerOf(extensionName), log);
  const dialog = new DialogAdapter(ask);
  const services = new ServiceCollection(
    [IStorageService, storage],
    [ILogService, logService],
    [IProductService, {_serviceBrand: undefined}],
    [ITelemetryService, NullTelemetryService],
    [IFileService, files],
    [IUriIdentityService, new SyncDescriptor(UriIdentityService)],
    [IExtensionService, new ExtensionServiceAdapter(activateByEvent)],
    [ICommandService, new SyncDescriptor(CommandService)],
    [INotificationService, new NotificationAdapter(ask)],
    [IDialogService, dialog],
    [IProgressService, new ProgressAdapter(ask)],
    [IExtensionStorageService, new SyncDescriptor(ExtensionStorageService)],
    [IConfigurationService, configuration],
    // One open folder and a built (non-development) app.
    [IWorkspaceContextService, {getWorkbenchState: () => WorkbenchState.FOLDER, getWorkspace: () => workspace, getWorkspaceFolder: () => workspace.folders[0]}],
    [IEnvironmentService, {isBuilt: true, isExtensionDevelopment: false}],
    // ConfigurationEditing: one default profile, no policies, no editor UI. The TextModel needs the undo, language and tree-sitter services (plain text: no tree-sitter).
    [IUserDataProfileService, {currentProfile: {isDefault: true, settingsResource: userSettings}}],
    [IUserDataProfilesService, {defaultProfile: {settingsResource: userSettings}}],
    [IFilesConfigurationService, {enableAutoSaveAfterShortDelay: () => ({dispose: () => {}})}],
    [IPreferencesService, {}],
    [IEditorService, {}],
    [IUndoRedoService, new SyncDescriptor(UndoRedoService)],
    [ITreeSitterLibraryService, {supportsLanguage: () => false}],
    [ILanguageService, new SyncDescriptor(LanguageService)],
    [ILanguageConfigurationService, new SyncDescriptor(LanguageConfigurationService)],
    [IBrowserWorkbenchEnvironmentService, {_serviceBrand: undefined}], // MainThreadSecretState injects it and never reads it
    [ISecretStorageService, new SecretStorageAdapter(ask, extensionIds)],
    [IHostService, new HostServiceAdapter()],
    [IUserActivityService, new UserActivityAdapter()],
    [IOpenerService, new OpenerAdapter(ask, log)],
    [IClipboardService, new ClipboardAdapter(ask)],
    // MainThreadFileSystemEventService: file events and watchers. Its file operation participants run only for working copy operations, which the sidecar never starts.
    [IWorkingCopyService, new SyncDescriptor(WorkingCopyService)],
    [IWorkingCopyFileService, new SyncDescriptor(WorkingCopyFileService)],
    [IBulkEditService, new BulkEditAdapter(ask, posixRoot, diskChanged, log, mirroredText)],
    // MainThreadQuickOpen: the card is in the app; labels and icon classes come from the vendor services.
    [IQuickInputService, quickInput],
    [ICustomEditorLabelService, new SyncDescriptor(CustomEditorLabelService)],
    [ILabelService, new SyncDescriptor(LabelService)],
    [IModelService, new SyncDescriptor(ModelService)],
    [ITextResourcePropertiesService, {getEOL: () => '\n'}],
    [IPathService, {defaultUriScheme: Schemas.file, userHome: () => URI.file(os.homedir())}],
    [IRemoteAgentService, {getEnvironment: () => Promise.resolve(null)}],
    [ILifecycleService, {}],
  );
  // Strict makes a service the vendor injects and we do not register an error; otherwise it arrives as undefined.
  const instantiation = new InstantiationService(services, process.env.BRCODE_STRICT_SERVICES === '1');
  const textFiles = new SettingsTextFiles(files, createSettingsModel((ctor, ...args) => Reflect.apply(instantiation.createInstance, instantiation, [ctor, ...args]) as never));
  services.set(ITextModelService, textFiles as never);
  services.set(ITextFileService, textFiles as never);
  configuration.setEditing(instantiation.createInstance(ConfigurationEditing, null));
  return {instantiation, storage, configuration, quickInput, dialog};
}
