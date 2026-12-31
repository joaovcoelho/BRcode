/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Node sidecar (KTD8, KTD19): plain Node, never Hermes. Bundled by scripts/build-eh.js into
// assets/eh/sidecar.js next to the vendor reh layout (out/bootstrap-fork.js).
//
// Hermes side (src/core/extHost.ts), NDJSON over stdio:
//   -> {type:'VSCODE_EXTHOST_IPC_READY'}         at once
//   <- StartDTO                                    first line
//   -> {type:'commands', items, removed?}          contributed commands of the runnable extensions
//   <- {type:'delta', disabledExtensionIds}        rescan; add/remove through $deltaExtensions
//   -> {type:'initialized', pid, socket, ms, ...}  vendor host Initialized, config + workspace sent
//   <- {type:'rpc', id, name, args}  -> {type:'rpcResult'|'rpcError', id, ...}
//   <- {type:'document', ...} -> {type:'diagnostics'|'output', ...}   see features.ts
//   -> hostRequest terminal* <- {type:'terminalEvent', kind, ...}   see terminals.ts
//   -> {type:'webview*', ...} <- rpc resolveWebviewView|postMessageToWebview   see webviews.ts
//   -> {type:'treeView*', ...} <- rpc treeChildren|treeItemClick|treeSetVisible   see treeViews.ts
//   -> {type:'log', text} / {type:'activated', id}
//   -> {type:'hostRequest', id, name, args} <- {type:'hostResult'|'hostError', id, ...}   see hostRequest.ts
//   <- rpc fallbackInventory -> every unbuilt MainThread method an extension called (mainThread.ts)
// Extension globalState/workspaceState: vendor MainThreadStorage over JSON files in stateDir (state.ts).
// Vendor side: PersistentProtocol + RPCProtocol over a unix socket under stateDir/run, to a
// forked extensionHostProcess that inherits our execArgv (the KTD18 platform preload).
//
// Type-checked against the vendor by scripts/typecheck-sidecar.js: esbuild only strips types.

import * as cp from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import {fileURLToPath} from 'url';
import {DisposableStore} from '../../vendor/vscode/src/vs/base/common/lifecycle.js';
import {WorkbenchMode} from '../../vendor/vscode/src/vs/platform/workspace/common/workspace.js';
import type {UriDto} from '../../vendor/vscode/src/vs/base/common/uri.js';
import type {IExtensionHostInitData} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extensionHostProtocol.js';
import {VSBuffer} from '../../vendor/vscode/src/vs/base/common/buffer.js';
import {MarshalledId} from '../../vendor/vscode/src/vs/base/common/marshallingIds.js';
import {cloneAndChange} from '../../vendor/vscode/src/vs/base/common/objects.js';
import {URI, type UriComponents} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {IFileService} from '../../vendor/vscode/src/vs/platform/files/common/files.js';
import {PersistentProtocol} from '../../vendor/vscode/src/vs/base/parts/ipc/common/ipc.net.js';
import {NodeSocket} from '../../vendor/vscode/src/vs/base/parts/ipc/node/ipc.net.js';
import {CommandsRegistry} from '../../vendor/vscode/src/vs/platform/commands/common/commands.js';
import {ConfigurationTarget, IConfigurationService} from '../../vendor/vscode/src/vs/platform/configuration/common/configuration.js';
import {MainThreadConfiguration} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadConfiguration.js';
import {MainThreadSecretState} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadSecretState.js';
import {MainThreadClipboard} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadClipboard.js';
import {MainThreadWindow} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadWindow.js';
import {ExtHostContext, MainContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import {isMessageOfType, MessageType} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extensionHostProtocol.js';
import {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';
import {authHandlers} from './auth.js';
import {type SettingsConfigurationService, updateExtensionSettings} from './configuration.js';
import {createAgentGuide, listHomeSkills} from './agentGuide.js';
import {watchWorkspaceFolder} from './fileWatcher.js';
import {activationEventsOf, contributedCommands, scanExtensions} from './extensions.js';
import {decorationHandlers} from './decorations.js';
import {editorHandlers, isEditorMessage, isShownEditor, onEditorMessage, openDiff, startTabs, type ReadFile} from './editors.js';
import {featureHandlers, isFeatureRequest, isMirrored, languageCommands, learnLanguages, mirroredText, openLanguages, provide, syncDocument} from './features.js';
import {parseProgramReport} from './callerTag.js';
import {createHostRequests} from './hostRequest.js';
import {createPageServer, type ServedPage} from './pageServer.js';
import {watchPreviewRequests} from './previewRequests.js';
import {IBulkEditService} from '../../vendor/vscode/src/vs/editor/browser/services/bulkEditService.js';
import {IUriIdentityService} from '../../vendor/vscode/src/vs/platform/uriIdentity/common/uriIdentity.js';
import {MainThreadBulkEdits, reviveWorkspaceEditDto} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadBulkEdits.js';
import {MainThreadCommands} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadCommands.js';
import {MainThreadFileSystemEventService} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadFileSystemEventService.js';
import {MainThreadMessageService} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadMessageService.js';
import {MainThreadProgress} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadProgress.js';
import {createActors, type FallbackHit} from './mainThread.js';
import {settingsModel} from './settingsModel.js';
import {ModalSourceMessages} from './hostServices.js';
import {MainThreadQuickOpen} from '../../vendor/vscode/src/vs/workbench/api/browser/mainThreadQuickOpen.js';
import {HostSchemeGuardFileSystem} from './fileSystem.js';
import {searchHandlers} from './search.js';
import type {TextSearchRequest} from '../core/searchTypes';
import {createTextSearch} from './textSearch.js';
import {createStorage, type ExtensionStorage} from './state.js';
import {handleInboundUri, urlHandlers} from './uris.js';
import {workbenchCommands} from './workbenchCommands.js';
import {applyTerminalEnv, clearTerminalEnv, terminalEnvHandlers} from './terminalEnv.js';
import {isTreeViewRequest, treeViewHandlers, treeViewRequest} from './treeViews.js';
import {statusBarHandlers} from './statusBar.js';
import {createTerminals} from './terminals.js';
import {extensionThemes} from './themes.js';
import {customEditors} from './customEditors.js';
import {pageBytes} from './webviewBytes.js';
import {isWebviewRequest, webviewHandlers, webviewRequest} from './webviews.js';

export type StartDTO = {
  type: 'start';
  /** Absolute POSIX path of the open workspace: the only folder the host sees. */
  posixRoot: string;
  name?: string;
  /** Absolute; filesDir/extensions on device (KTD22). */
  extensionsDir: string;
  builtinDir?: string;
  /** Absolute; filesDir/eh on device: storage, logs, and run/ for the socket. */
  stateDir: string;
  /** Untrusted: restricted mode, extensions with a `main` are not activated. */
  trusted: boolean;
  disabledExtensionIds: string[];
  urlRewrites?: unknown[];
  quality?: string;
};

type Json = Record<string, unknown>;

const DIST = path.dirname(fileURLToPath(import.meta.url));
const t0 = Date.now();
const inventory = new Map<string, FallbackHit>();
let rpc: RPCProtocol | undefined;
/** The vendor MainThread* instances of the running host; disposed when it exits. */
const adoptedStore = new DisposableStore();
let host: cp.ChildProcess | undefined;
let current: StartDTO | undefined;
let storage: ExtensionStorage | undefined;
let running: Json[] = [];
let terminals: ReturnType<typeof createTerminals> | undefined;
let versionId = 1;

function emit(msg: Json): void {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function log(text: string): void {
  emit({type: 'log', text: text.length > 2000 ? text.slice(0, 2000) + '...' : text});
}

const hostRequests = createHostRequests(emit);
const pageServer = createPageServer();
/** Less than `brcode preview` waits. */
const PREVIEW_TIMEOUT_MS = 8000;

/** Asks Hermes (src/core/extHost.ts setHostRequestHandler) and waits for its answer. */
export function hostRequest(name: string, args: unknown, timeoutMs: number): Promise<unknown> {
  return hostRequests.request(name, args, timeoutMs);
}

/** Same conversion as vendor contextKeyService.ts stringifyURIs. */
const stringifyUris = (value: unknown) =>
  cloneAndChange(value, obj => {
    if (typeof obj === 'object' && (obj as {$mid?: number}).$mid === MarshalledId.Uri) {
      return URI.revive(obj).toString();
    }
    return obj instanceof URI ? obj.toString() : undefined;
  });
const readFile: ReadFile = async uri => (await storage!.instantiation.invokeFunction(a => a.get(IFileService)).readFile(uri)).value.toString();
const workbench = workbenchCommands(CommandsRegistry, hostRequest, stringifyUris, {
  ...languageCommands(() => rpc),
  '_workbench.diff': (left: UriComponents, right: UriComponents, label?: unknown) => rpc && openDiff(hostRequest, rpc, readFile, left, right, label),
});

function logInventory(): void {
  for (const hit of inventory.values()) {
    log(`fallback: ${hit.sid}.${hit.method} x${hit.count}${hit.extensionId ? ` (${hit.extensionId})` : ''}`);
  }
}

function initData(dto: StartDTO, runnable: Json[], workspaceId: string, name: string): UriDto<IExtensionHostInitData> {
  const file = (p: string) => URI.file(p).toJSON() as UriDto<URI>;
  const extensions = runnable as unknown as UriDto<IExtensionHostInitData>['extensions']['allExtensions'];
  const version = JSON.parse(fs.readFileSync(path.join(DIST, 'package.json'), 'utf8')).version;
  return {
    version,
    quality: dto.quality,
    parentPid: 0, // the host exits when our socket closes; no native watchdog on Android
    environment: {
      isExtensionDevelopmentDebug: false,
      appName: 'BRcode',
      appHost: 'desktop', // as VS Code desktop reports it; extensions branch on 'desktop' vs a web embedder
      appRoot: file(DIST),
      appLanguage: 'en',
      isExtensionTelemetryLoggingOnly: true,
      appUriScheme: 'brcode',
      globalStorageHome: file(path.join(dto.stateDir, 'globalStorage')),
      workspaceStorageHome: file(path.join(dto.stateDir, 'workspaceStorage')),
      skipWorkspaceStorageLock: true,
    },
    workspace: {id: workspaceId, name},
    extensions: {
      versionId: 1,
      allExtensions: extensions,
      myExtensions: extensions.map(e => e.identifier),
      activationEvents: activationEventsOf(runnable),
    },
    telemetryInfo: {sessionId: 'brcode', machineId: 'brcode', sqmId: '', devDeviceId: 'brcode', firstSessionDate: new Date(0).toUTCString()},
    logLevel: 3, // Info
    loggers: [],
    logsLocation: file(path.join(dto.stateDir, 'logs')),
    autoStart: true,
    remote: {isRemote: false, authority: undefined, connectionData: null},
    consoleForward: {includeStack: false, logNative: false},
    uiKind: 1, // Desktop
  };
}

const editorsOfExtensions = customEditors(emit);

function startRpc(protocol: PersistentProtocol, dto: StartDTO, workspaceId: string, name: string, state: ExtensionStorage): RPCProtocol {
  const r = new RPCProtocol(protocol);
  terminals = createTerminals(hostRequest, () => r.getProxy(ExtHostContext.ExtHostTerminalService) as never, log);
  const actor = createActors({log, inventory, onActivated: id => emit({type: 'activated', id}), extra: {
    ...featureHandlers(emit),
    ...editorHandlers(hostRequest, () => r, log, readFile),
    ...decorationHandlers(emit, isShownEditor),
    ...webviewHandlers(emit),
    ...editorsOfExtensions.handlers,
    ...treeViewHandlers(emit),
    ...statusBarHandlers(emit),
    ...terminalEnvHandlers(),
    ...terminals.handlers,
    ...urlHandlers(),
    ...searchHandlers(dto.posixRoot, () => r.getProxy(ExtHostContext.ExtHostWorkspace), log, () => state.instantiation.invokeFunction(a => {
      const config = a.get(IConfigurationService);
      return {files: config.getValue<Record<string, unknown>>('files.exclude'), search: config.getValue<Record<string, unknown>>('search.exclude')};
    })),
    ...authHandlers(hostRequest, () => r.getProxy(ExtHostContext.ExtHostAuthentication), event => r.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(event, 1 /* ActivationKind.Immediate */), path.join(dto.stateDir, 'auth-allowed.json'), log),
  }});
  for (const id of Object.values(MainContext)) {
    r.set(id, actor(id.sid) as never);
  }
  // The vendor classes only call getProxy on their IExtHostContext; the RPCProtocol has it.
  const adopt = (id: {sid: string}, instance: object) => r.set(id as never, adoptedStore.add(instance as never));
  adopt(MainContext.MainThreadStorage, state.createMainThread(r as never));
  adopt(MainContext.MainThreadWindow, state.instantiation.createInstance(MainThreadWindow, r as never));
  adopt(MainContext.MainThreadClipboard, state.instantiation.createInstance(MainThreadClipboard, r as never));
  adopt(MainContext.MainThreadSecretState, state.instantiation.createInstance(MainThreadSecretState, r as never));
  adopt(MainContext.MainThreadBulkEdits, state.instantiation.createInstance(MainThreadBulkEdits, r as never));
  adopt(MainContext.MainThreadCommands, state.instantiation.createInstance(MainThreadCommands, r as never));
  adopt(MainContext.MainThreadMessageService, new ModalSourceMessages(state.instantiation.createInstance(MainThreadMessageService, r as never), state.dialog));
  adopt(MainContext.MainThreadProgress, state.instantiation.createInstance(MainThreadProgress, r as never));
  adopt(MainContext.MainThreadQuickOpen, state.instantiation.createInstance(MainThreadQuickOpen, r as never));
  // The vendor class sends $initializeConfiguration itself and $acceptConfigurationChanged on every change.
  adopt(MainContext.MainThreadFileSystemEventService, state.instantiation.createInstance(MainThreadFileSystemEventService, r as never));
  // The vendor workbench watches the open folder recursively; the extension host drops uncorrelated watches inside it and relies on that.
  // What an agent or any other program writes reaches the user's own folder without waiting for a terminal command to end.
  adoptedStore.add(watchWorkspaceFolder(state.instantiation, URI.file(dto.posixRoot), log, () => void hostRequest('folderChanged', {}, 10 * 60_000).catch(() => {})));
  adopt(MainContext.MainThreadConfiguration, state.instantiation.createInstance(MainThreadConfiguration, r as never));
  adopt(MainContext.MainThreadFileSystem, state.instantiation.createInstance(HostSchemeGuardFileSystem, r as never));
  // ponytail: the host only sees the open workspace, but nothing stops extension code from reading
  // other workspaces under filesDir; real isolation needs an Android isolatedProcess (deferred).
  r.getProxy(ExtHostContext.ExtHostWorkspace).$initializeWorkspace(
    {id: workspaceId, name, folders: [{uri: URI.file(dto.posixRoot).toJSON(), name, index: 0}]},
    WorkbenchMode.Editor,
    dto.trusted,
  );
  startTabs(r);
  return r;
}

function start(msg: StartDTO): void {
  // The extensions VS Code builds in (scripts/build-pdf.js) are part of the host bundle.
  const dto = {...msg, builtinDir: path.join(DIST, 'extensions')};
  const name = dto.name || path.basename(dto.posixRoot);
  const workspaceId = path.basename(dto.posixRoot);
  const {runnable, restricted} = scanExtensions(dto);
  current = dto;
  running = runnable;
  learnLanguages(runnable);
  emit({type: 'commands', items: contributedCommands(runnable)});
  runnable.forEach(e => workbench.add(idOf(e), e));
  if (restricted.length) {
    log(`restricted mode: not activating ${restricted.join(', ')} until the folder is trusted`);
  }
  try {
    watchPreviewRequests(path.join(path.dirname(process.env.HOME!), 'preview'), () => current?.posixRoot, uri => hostRequest('previewFile', {uri}, PREVIEW_TIMEOUT_MS));
  } catch (err) {
    log(`brcode preview is off: ${err instanceof Error ? err.message : String(err)}`);
  }
  pageBytes.start(dto.stateDir);
  const runDir = path.join(dto.stateDir, 'run');
  fs.mkdirSync(runDir, {recursive: true});
  // A unix socket path must stay under 108 bytes; filesDir/eh/run/<pid>.sock is about 50.
  const socketPath = path.join(runDir, `${process.pid}.sock`);
  fs.rmSync(socketPath, {force: true});

  const server = net.createServer(socket => {
    const protocol = new PersistentProtocol({socket: new NodeSocket(socket, 'brcode-sidecar')});
    const sub = protocol.onMessage(msg => {
      if (isMessageOfType(msg, MessageType.Ready)) {
        protocol.send(VSBuffer.fromString(JSON.stringify(initData(dto, runnable, workspaceId, name))));
      } else if (isMessageOfType(msg, MessageType.Initialized)) {
        sub.dispose();
        rpc = startRpc(protocol, dto, workspaceId, name, storage!);
        emit({
          type: 'initialized',
          pid: host?.pid,
          socket: socketPath,
          ms: Date.now() - t0,
          extensions: runnable.length,
          restricted: restricted.length,
        });
        sendThemes();
      }
    });
    server.close(); // one host per sidecar
  });
  // State is loaded before the host is forked, so it is there when the first extension activates.
  const listen = () => server.listen(socketPath, () => {
    host = cp.fork(path.join(DIST, 'out', 'bootstrap-fork.js'), ['--type=extensionHost', '--skipWorkspaceStorageLock'], {
      cwd: dto.posixRoot,
      env: {
        ...process.env,
        VSCODE_ESM_ENTRYPOINT: 'vs/workbench/api/node/extensionHostProcess',
        VSCODE_EXTHOST_IPC_HOOK: socketPath,
        VSCODE_HANDLES_UNCAUGHT_ERRORS: 'true',
        BRCODE_EXTENSIONS_DIR: dto.extensionsDir,
        BRCODE_BUILTIN_EXTENSIONS_DIR: dto.builtinDir,
        BRCODE_URL_REWRITES: JSON.stringify(dto.urlRewrites ?? []),
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    for (const stream of [host.stdout, host.stderr]) {
      stream?.setEncoding('utf8');
      stream?.on('data', (chunk: string) =>
        chunk.split('\n').filter(Boolean).forEach(line => {
          const report = parseProgramReport(line);
          if (report) {
            hostRequest('glibcProgram', report, 10 * 60_000).catch(() => {});
          } else {
            log(`host: ${line}`);
          }
        }),
      );
    }
    host.on('exit', (code, signal) => {
      log(`extension host exited (${code ?? signal})`);
      logInventory();
      adoptedStore.dispose();
      hostRequests.rejectAll('extension host exited');
      storage?.quickInput.closeAll();
      exitAfterFlush(1);
    });
  });
  updateExtensionSettings({add: runnable, remove: []}, log);
  createStorage(dto.stateDir, dto.posixRoot, log, {
    ask: hostRequest,
    extensionName: id => {
      const e = running.find(x => idOf(x).toLowerCase() === id.toLowerCase());
      return (e?.displayName || e?.name) as string | undefined;
    },
    extensionIds: () => running.map(idOf),
    mirroredText,
    diskChanged: (uri, text) => {
      if (rpc && isMirrored(uri)) {
        syncDocument(rpc, uri, text);
      }
    },
    activateByEvent: event => rpc?.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(event, 1 /* ActivationKind.Immediate */) ?? Promise.resolve(),
  }).then(async s => {
    storage = s;
    // A settings file that cannot load leaves the extension defaults; it must not stop the host.
    await s.instantiation.invokeFunction(a => (a.get(IConfigurationService) as SettingsConfigurationService).initialize())
      .catch(err => log(`settings failed to load, using defaults: ${err instanceof Error ? err.message : String(err)}`));
    listen();
  }).catch(err => {
    log(`extension state failed to load: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}

function exitAfterFlush(code: number): void {
  (storage?.storage.close() ?? Promise.resolve()).finally(() => process.exit(code));
}

const idOf = (e: Json) => (e.identifier as {value: string}).value;

/**
 * KTD27: install and enable add through $deltaExtensions, no restart; a disable or uninstall of a
 * never-activated extension removes it the same way (Hermes restarts the host for activated ones).
 */
async function applyDelta(msg: {disabledExtensionIds?: unknown}): Promise<void> {
  if (!rpc || !current) {
    return;
  }
  const disabled = Array.isArray(msg.disabledExtensionIds) ? msg.disabledExtensionIds.map(String) : current.disabledExtensionIds;
  current = {...current, disabledExtensionIds: disabled};
  const {runnable} = scanExtensions(current);
  const before = new Set(running.map(idOf));
  const after = new Set(runnable.map(idOf));
  const toAdd = runnable.filter(e => !before.has(idOf(e)));
  const toRemove = running.filter(e => !after.has(idOf(e)));
  running = runnable;
  sendThemes();
  if (!toAdd.length && !toRemove.length) {
    return;
  }
  learnLanguages(toAdd);
  updateExtensionSettings({add: toAdd, remove: toRemove}, log);
  const removeIds = toRemove.map(e => e.identifier);
  toRemove.forEach(e => {
    clearTerminalEnv(idOf(e));
    workbench.remove(idOf(e));
  });
  toAdd.forEach(e => workbench.add(idOf(e), e));
  await rpc.getProxy(ExtHostContext.ExtHostExtensionService).$deltaExtensions({
    versionId: ++versionId,
    toAdd: toAdd as never,
    toRemove: removeIds as never,
    addActivationEvents: activationEventsOf(toAdd),
    myToAdd: toAdd.map(e => e.identifier) as never,
    myToRemove: removeIds as never,
  });
  emit({type: 'commands', items: contributedCommands(toAdd), removed: contributedCommands(toRemove).map(c => c.id)});
  log(`delta: +${toAdd.map(idOf).join(',') || '-'} -${toRemove.map(idOf).join(',') || '-'}`);
  // The host fires each activation event once, so an added extension whose event already fired
  // (an open python file, '*') is activated by id, as the workbench does after a delta.
  const fired = new Set(['*', 'onStartupFinished', ...openLanguages().map(l => `onLanguage:${l}`)]);
  const service = rpc.getProxy(ExtHostContext.ExtHostExtensionService);
  for (const ext of toAdd) {
    const activationEvent = (ext.activationEvents as string[]).find(e => fired.has(e));
    if (activationEvent) {
      await service.$activate(ext.identifier as never, {startup: false, extensionId: ext.identifier as never, activationEvent});
    }
  }
}

let themesSent: Promise<unknown> = Promise.resolve();

/** The app draws the themes, so it gets them resolved: after each start and each change of the extensions, in order. */
function sendThemes(): void {
  // A theme is data: a folder that is not trusted keeps the themes of the extensions it does not run.
  const {runnable} = scanExtensions({...current!, trusted: true});
  themesSent = themesSent
    .then(async () => hostRequest('extensionThemes', await extensionThemes(runnable, log), 60_000))
    .catch(err => log(`themes: ${err instanceof Error ? err.message : String(err)}`));
}

/** A provider's WorkspaceEdit DTO (a rename or code action) goes through the same service as workspace.applyEdit. */
function applyWorkspaceEdit(dto: unknown): Promise<boolean> {
  return storage!.instantiation.invokeFunction(accessor => {
    const bulkEdits = accessor.get(IBulkEditService);
    const edit = reviveWorkspaceEditDto(dto as never, accessor.get(IUriIdentityService));
    return bulkEdits.apply(edit).then(result => result.isApplied);
  });
}

async function executeCommand(id: string, args: unknown[] = []): Promise<unknown> {
  await rpc!.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(`onCommand:${id}`, 0 /* ActivationKind.Normal */);
  return rpc!.getProxy(ExtHostContext.ExtHostCommands).$executeContributedCommand(id, ...args);
}

async function handleRpc(msg: {id: number; name: string; args?: unknown}): Promise<void> {
  try {
    if (msg.name === 'fallbackInventory') {
      emit({type: 'rpcResult', id: msg.id, result: [...inventory.values()]});
      return;
    }
    if (!rpc) {
      throw new Error('extension host not ready');
    }
    if (isFeatureRequest(msg.name)) {
      emit({type: 'rpcResult', id: msg.id, result: (await provide(rpc, msg.name, msg.args as never, applyWorkspaceEdit, executeCommand)) ?? null});
      return;
    }
    if (msg.name === 'settingsModel' || msg.name === 'updateSetting') {
      const configuration = storage!.instantiation.invokeFunction(a => a.get(IConfigurationService));
      let result: unknown = null;
      if (msg.name === 'updateSetting') {
        const {key, value} = msg.args as {key: string; value?: unknown};
        // brcode.* settings belong to the app's own settings file, not the extension host's.
        if (!key.startsWith('brcode.')) {
          await configuration.updateValue(key, value, ConfigurationTarget.USER);
        }
      } else {
        result = settingsModel(key => configuration.inspect(key).userValue);
      }
      emit({type: 'rpcResult', id: msg.id, result});
      return;
    }
    if (msg.name === 'quickInputEvent') {
      const {id, ...event} = msg.args as {id: number; event: string};
      storage?.quickInput.dispatch(id, event);
      emit({type: 'rpcResult', id: msg.id, result: null});
      return;
    }
    if (msg.name === 'terminalEnv') {
      const folder = current && {uri: URI.file(current.posixRoot), name: current.name || path.basename(current.posixRoot), index: 0};
      emit({type: 'rpcResult', id: msg.id, result: await applyTerminalEnv(msg.args as {[k: string]: string}, folder && {workspaceFolder: folder})});
      return;
    }
    if (msg.name === 'agentGuide') {
      const {action, text, home, stateFile} = msg.args as {action: 'setup' | 'install' | 'status'; text: string; home: string; stateFile: string};
      const guide = createAgentGuide(home, stateFile);
      emit({type: 'rpcResult', id: msg.id, result: action === 'status' ? guide.status() : guide[action](text)});
      return;
    }
    if (msg.name === 'openPage') {
      emit({type: 'rpcResult', id: msg.id, result: await pageServer.open(msg.args as ServedPage)});
      return;
    }
    if (msg.name === 'closePage') {
      pageServer.close(msg.args as ServedPage);
      emit({type: 'rpcResult', id: msg.id, result: null});
      return;
    }
    if (msg.name === 'homeSkills') {
      emit({type: 'rpcResult', id: msg.id, result: listHomeSkills((msg.args as {home: string}).home)});
      return;
    }
    if (msg.name === 'handleExternalUri') {
      const {uri, confirmed} = msg.args as {uri: string; confirmed?: boolean};
      const parsed = URI.parse(uri);
      const result = await handleInboundUri(
        parsed,
        confirmed === true,
        id => running.some(e => idOf(e).toLowerCase() === id),
        id => rpc!.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(`onUri:${id}`, 1 /* ActivationKind.Immediate */),
        handle => rpc!.getProxy(ExtHostContext.ExtHostUrls).$handleExternalUri(handle, parsed),
      );
      emit({type: 'rpcResult', id: msg.id, result});
      return;
    }
    if (isWebviewRequest(msg.name)) {
      emit({type: 'rpcResult', id: msg.id, result: await webviewRequest(rpc, msg.name, msg.args as never)});
      return;
    }
    if (editorsOfExtensions.isRequest(msg.name)) {
      emit({type: 'rpcResult', id: msg.id, result: await editorsOfExtensions.request(rpc, msg.name, msg.args as never)});
      return;
    }
    if (isTreeViewRequest(msg.name)) {
      emit({type: 'rpcResult', id: msg.id, result: await treeViewRequest(rpc, msg.name, msg.args as never)});
      return;
    }
    if (msg.name !== 'executeContributedCommand') {
      // ponytail: the shim-era RPC names (tasks, tests, debug) answer empty for now.
      emit({type: 'rpcResult', id: msg.id, result: null});
      return;
    }
    const id = typeof msg.args === 'string' ? msg.args : String((msg.args as {id?: unknown})?.id);
    const args = (msg.args as {args?: unknown})?.args;
    const result = await executeCommand(id, Array.isArray(args) ? args : []);
    emit({type: 'rpcResult', id: msg.id, result: result === undefined ? null : result});
  } catch (err) {
    emit({type: 'rpcError', id: msg.id, error: err instanceof Error ? err.message : String(err)});
  }
}

let textSearch: ReturnType<typeof createTextSearch> | undefined;

function onLine(line: string): void {
  let msg: {type?: unknown; id?: unknown; name?: unknown; args?: unknown; result?: unknown; message?: unknown};
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.type === 'start' && !current) {
    start(msg as StartDTO);
  } else if (msg.type === 'document' && rpc) {
    const d = msg as {uri?: unknown; text?: unknown; versionId?: unknown};
    if (typeof d.uri === 'string' && typeof d.text === 'string') {
      syncDocument(rpc, d.uri, d.text, typeof d.versionId === 'number' ? d.versionId : undefined);
    }
  } else if (isEditorMessage(msg.type) && rpc) {
    onEditorMessage(rpc, msg as never);
  } else if (msg.type === 'textSearch' && current) {
    const {id, query} = msg as {id: number; query: TextSearchRequest};
    textSearch ??= createTextSearch(current.posixRoot, path.join(current.stateDir, 'searchCopies'), emit, log);
    void textSearch.start(id, query);
  } else if (msg.type === 'textSearchCancel') {
    textSearch?.cancel(msg.id as number);
  } else if (msg.type === 'terminalEvent' && rpc) {
    terminals?.onEvent(msg as never);
  } else if (msg.type === 'delta') {
    applyDelta(msg as {disabledExtensionIds?: unknown}).catch(err => log(`delta failed: ${err instanceof Error ? err.message : String(err)}`));
  } else if (msg.type === 'hostResult' || msg.type === 'hostError') {
    hostRequests.settle(msg);
  } else if (msg.type === 'rpc' && typeof msg.id === 'number' && typeof msg.name === 'string') {
    void handleRpc(msg as {id: number; name: string; args?: unknown});
  }
}

let carry = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  const lines = (carry + chunk).split('\n');
  carry = lines.pop() ?? '';
  lines.filter(Boolean).forEach(onLine);
});
// Hermes went away (kill or app death): take the host down with us.
process.stdin.on('end', () => {
  hostRequests.rejectAll('stdin closed');
  storage?.quickInput.closeAll();
  adoptedStore.dispose();
  host?.removeAllListeners('exit'); // exit 0 here, not 1 from the host exit handler
  host?.kill();
  exitAfterFlush(0);
});
emit({type: 'VSCODE_EXTHOST_IPC_READY', pid: process.pid});
