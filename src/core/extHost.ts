/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createDecorator, getServices} from './instantiation';
import {contributeCommand, hasCommand, removeCommand} from './commands';
import {asFileUri, toAbs} from './files';
import type {MarkerDTO} from './markers';
import type {DecorationDTO, ProviderDTO} from '../ui/monaco/protocol';
import type {Spec as ProcSpec} from '../../specs/NativeBRCoreProc';
import {getPublishedIdentity} from './workspace';
import {userActed} from '../services/panels';

export type ExtHostStartDTO = {
  posixRoot: string;
  execPath: string;
  quality: 'stable';
  extensionsDir: string;
  disabledExtensionIds?: string[];
  /** Untrusted (default): restricted mode, extensions with a `main` are not activated. */
  trusted?: boolean;
  /** Download rewrites the user picked in the glibc notice; scripts/eh-caller.cjs applies them. */
  urlRewrites?: Array<{extensionId: string; from: string; to: string}>;
};

export type ExtHostState = 'stopped' | 'starting' | 'ready' | 'crashed';

export type ExtHostStatusDTO = {
  state: ExtHostState;
  protocol: 'vscode-ext-host';
  pid?: number;
  lastError?: string;
};

export type ExtHostSpawnRequest = {
  execPath: string;
  args: string[];
  cwd: string;
  onStdout: (line: string) => void;
  onExit: (code: number) => void;
};

export type ExtHostSpawnHandle = {
  pid?: number;
  write?: (data: string) => void;
  kill: () => void;
};

/** Answers a sidecar hostRequest (src/sidecar/hostRequest.ts); a throw goes back as hostError. */
export type HostRequestHandler = (args: unknown) => unknown;

export type ExtHostSpawnAdapter = (
  req: ExtHostSpawnRequest,
) => ExtHostSpawnHandle | Promise<ExtHostSpawnHandle>;

export type SidecarHooks = {
  onDiagnostics?: (uri: string, items: MarkerDTO[]) => void;
  onOutput?: (name: string, text: string) => void;
  onTextSearch?: (msg: {type: string; id?: unknown}) => void;
  /** The full list of formatting, rename and signature help providers; empty when the sidecar is gone. */
  onProviders?: (items: ProviderDTO[]) => void;
  /** The full decoration set of the shown document; empty when the sidecar is gone (src/sidecar/decorations.ts). */
  onDecorations?: (items: DecorationDTO[]) => void;
  /** Every sidecar `webview*` event as sent (src/sidecar/webviews.ts); the UI renders from these. */
  onWebview?: (event: {type: string; [key: string]: unknown}) => void;
  /** Every sidecar `treeView*` event as sent (src/sidecar/treeViews.ts). */
  onTreeView?: (event: {type: string; [key: string]: unknown}) => void;
  /** Every sidecar `statusEntry` and `statusEntryDispose` event (src/sidecar/statusBar.ts). */
  onStatusEntry?: (event: {type: string; [key: string]: unknown}) => void;
};

const LANG_METHODS = new Set([
  'provideCompletionItems',
  'provideHover',
  'provideDefinition',
  'provideDocumentFormattingEdits',
  'provideDocumentRangeFormattingEdits',
  'provideOnTypeFormattingEdits',
  'provideRenameEdits',
  'resolveRenameLocation',
  'provideSignatureHelp',
  'provideCodeActions',
  'applyCodeAction',
  'releaseCodeActions',
  'provideReferences',
  'provideDocumentHighlights',
  'provideDocumentSymbols',
  'provideFoldingRanges',
  'provideDocumentLinks',
  'provideInlayHints',
  'provideCodeLenses',
  'resolveCodeLens',
  'runCodeLens',
  'releaseCodeLenses',
  'provideSelectionRanges',
  'provideInlineCompletions',
  'runInlineCompletion',
  'releaseInlineCompletions',
  'provideDocumentSemanticTokens',
  'provideWorkspaceSymbols',
]);

/** Every request the app may send. A name that is not here never leaves the app. */
export const RPC_METHODS = new Set([
  'agentGuide',
  'homeSkills',
  'openPage',
  'closePage',
  ...LANG_METHODS,
  'debugLaunch',
  'executeContributedCommand',
  'quickInputEvent',
  'listContributedTasks',
  'listTests',
  'runTest',
  'resolveWebviewView',
  'postMessageToWebview',
  'disposeWebviewPanel',
  'openCustomEditor',
  'closeCustomEditor',
  'webviewPanelViewStates',
  'webviewViewVisibility',
  'treeChildren',
  'treeItemClick',
  'treeSetVisible',
  'fallbackInventory',
  'terminalEnv',
  'handleExternalUri',
  'settingsModel',
  'updateSetting',
]);

const RPC_TIMEOUT_MS = 2000;
/** A rename or code action waits for the provider and then for the edits to land in the open buffers and on disk. */
const RENAME_TIMEOUT_MS = 20000;
/** Asked while the extensions of a new host still start, which keeps it busy. */
const GUIDE_TIMEOUT_MS = 20000;
/** Resolving a view (webview or tree) may activate its extension first (onView:<id>). */
const RESOLVE_VIEW_TIMEOUT_MS = 30000;
/** Spawn to Initialized, counted after the KTD25 extraction. Measured on the API 34 emulator: see U6 receipt. */
export const START_TIMEOUT_MS = 15000;
const MAX_AUTO_RESTARTS = 3;
const RESTART_DELAY_MS = 1000;
const HEALTHY_UPTIME_MS = 60_000;

export interface IExtHostService {
  start(dto?: Partial<ExtHostStartDTO>): Promise<ExtHostStatusDTO>;
  stop(): Promise<void>;
  getStatus(): ExtHostStatusDTO;
  /** Fires on every state transition (starting, ready, crashed, stopped); returns the unsubscribe. */
  onStatus(fn: (status: ExtHostStatusDTO) => void): () => void;
  invokeMainThread(name: string, args?: unknown): Promise<unknown>;
  /** Pushes a buffer to the sidecar's document mirror (KTD9); dropped while not ready. */
  syncDocument(uri: string, text: string, versionId: number): void;
  /** Pushes one editor-model event (A1: editor, documentClosed, documentDirty, documentSaved); dropped while not ready. */
  sendEditorEvent(event: {type: string} & Record<string, unknown>): void;
  setSpawn(spawn: ExtHostSpawnAdapter | undefined): void;
  setHooks(hooks: SidecarHooks | undefined): void;
  setHostRequestHandler(name: string, handler: HostRequestHandler | undefined): void;
  isNoopActivated(): boolean;
  /** Ids the running host reported activated since it started. */
  isActivated(id: string): boolean;
  /** KTD27: the sidecar rescans and adds or removes through $deltaExtensions; false when not ready. */
  deltaExtensions(disabledExtensionIds: string[]): boolean;
}

export const IExtHostService = createDecorator<IExtHostService>('extHostService');

const PROTOCOL = 'vscode-ext-host' as const;
const READY_TYPE = 'VSCODE_EXTHOST_IPC_READY';
const INITIALIZED_TYPE = 'initialized';

type PendingRpc = {
  resolve: (value: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
};

class ExtHostSupervisor implements IExtHostService {
  private state: ExtHostState = 'stopped';
  private pid: number | undefined;
  private lastError: string | undefined;
  private noopActivated = false;
  private spawnAdapter: ExtHostSpawnAdapter | undefined;
  private hooks: SidecarHooks | undefined;
  private child: ExtHostSpawnHandle | undefined;
  private initLine = '';
  private rpcSeq = 0;
  private pending = new Map<number, PendingRpc>();
  private lastDto: Partial<ExtHostStartDTO> | undefined;
  private restarts = 0;
  private startTimer: ReturnType<typeof setTimeout> | undefined;
  private restartTimer: ReturnType<typeof setTimeout> | undefined;
  private spawnedAt = 0;
  private lastLine = '';
  /** Bumped by stop() and each boot: a boot that awaited past a newer one gives up. */
  private generation = 0;
  private activated = new Set<string>();
  /** Palette entries the sidecar contributed; a new host re-sends those still enabled. */
  private contributed = new Set<string>();
  /** Uris the sidecar published markers for; emptied when that host stops or crashes. */
  private diagnosed = new Set<string>();
  /** Settles the start() awaiting Initialized, so stop() never leaves it pending. */
  private finishStart: (() => void) | undefined;
  private readyAt = 0;
  private hostHandlers = new Map<string, HostRequestHandler>();
  private statusListeners = new Set<(status: ExtHostStatusDTO) => void>();

  onStatus(fn: (status: ExtHostStatusDTO) => void): () => void {
    this.statusListeners.add(fn);
    return () => {
      this.statusListeners.delete(fn);
    };
  }

  isActivated(id: string): boolean {
    return this.activated.has(id.toLowerCase());
  }

  deltaExtensions(disabledExtensionIds: string[]): boolean {
    // Kept even when not ready: a (re)boot starts with it and Initialized sends what changed.
    this.lastDto = {...this.lastDto, disabledExtensionIds};
    if (this.state !== 'ready' || !this.child?.write) {
      return false;
    }
    this.child.write(JSON.stringify({type: 'delta', disabledExtensionIds}) + '\n');
    return true;
  }

  setSpawn(spawn: ExtHostSpawnAdapter | undefined): void {
    this.spawnAdapter = spawn;
  }

  setHooks(hooks: SidecarHooks | undefined): void {
    this.hooks = hooks;
  }

  setHostRequestHandler(name: string, handler: HostRequestHandler | undefined): void {
    if (handler) {
      this.hostHandlers.set(name, handler);
    } else {
      this.hostHandlers.delete(name);
    }
  }

  isNoopActivated(): boolean {
    return this.noopActivated;
  }

  getStatus(): ExtHostStatusDTO {
    const status: ExtHostStatusDTO = {state: this.state, protocol: PROTOCOL};
    if (this.pid != null) {
      status.pid = this.pid;
    }
    if (this.lastError != null) {
      status.lastError = this.lastError;
    }
    return status;
  }

  async invokeMainThread(name: string, args?: unknown): Promise<unknown> {
    if (RPC_METHODS.has(name)) {
      return this.callRpc(name, args);
    }
    const err = new Error(`NotImplemented: ${name}`) as Error & {code: string};
    err.name = 'NotImplemented';
    err.code = 'NotImplemented';
    throw err;
  }

  syncDocument(uri: string, text: string, versionId: number): void {
    if (this.state === 'ready') {
      this.child?.write?.(JSON.stringify({type: 'document', uri, text, versionId}) + '\n');
    }
  }

  sendEditorEvent(event: {type: string} & Record<string, unknown>): void {
    if (this.state === 'ready') {
      this.child?.write?.(JSON.stringify(event) + '\n');
    }
  }

  async stop(): Promise<void> {
    clearTimeout(this.startTimer);
    clearTimeout(this.restartTimer);
    this.restarts = 0;
    this.generation += 1;
    this.child?.kill();
    this.child = undefined;
    this.state = 'stopped';
    this.pid = undefined;
    this.lastError = undefined;
    this.noopActivated = false;
    this.activated.clear();
    this.contributed.forEach(removeCommand);
    this.contributed.clear();
    this.clearDiagnostics();
    this.failPending();
    this.emitStatus();
    this.finishStart?.();
  }

  async start(dto?: Partial<ExtHostStartDTO>): Promise<ExtHostStatusDTO> {
    if (this.state === 'ready' || this.state === 'starting') {
      return this.getStatus();
    }
    this.lastDto = dto;
    return this.boot();
  }

  private async boot(): Promise<ExtHostStatusDTO> {
    const dto = this.lastDto;
    const gen = ++this.generation;
    const posixRoot = dto?.posixRoot ?? getPublishedIdentity()?.posixRoot;
    if (!posixRoot) {
      this.state = 'stopped';
      this.lastError = 'posixRoot missing';
      this.emitStatus();
      return this.getStatus();
    }
    this.state = 'starting';
    this.lastError = undefined;
    this.pid = undefined;
    this.noopActivated = false;
    this.lastLine = '';
    this.activated.clear();
    this.contributed.forEach(removeCommand);
    this.contributed.clear();
    this.emitStatus();

    let execPath: string;
    try {
      execPath = await resolveExecPath(dto?.execPath);
    } catch (err) {
      if (gen === this.generation) {
        this.state = 'stopped';
        this.lastError = err instanceof Error ? err.message : String(err);
        this.emitStatus();
      }
      return this.getStatus();
    }

    // KTD25: assets/eh is unzipped to filesDir/eh/dist by stamp; '' when the APK has none.
    const extractStart = Date.now();
    let dist: string;
    try {
      dist = await prepareSidecar();
    } catch (err) {
      if (gen === this.generation) {
        this.markCrashed(1, err instanceof Error ? err.message : String(err));
      }
      return this.getStatus();
    }
    const extractMs = Date.now() - extractStart;
    if (gen !== this.generation) {
      return this.getStatus(); // stopped or restarted while extracting
    }

    const cwd = toAbs(posixRoot);
    const dirs = extHostDirs();
    const quality: ExtHostStartDTO['quality'] = 'stable';
    // KTD22: extensions and their state live in app storage, never in the mirrored workspace.
    const extensionsDir = dto?.extensionsDir ?? asFileUri(dirs.extensionsDir);
    if (!dist) {
      this.markCrashed(1, 'this APK ships no extension host (assets/eh)');
      return this.getStatus();
    }
    const args = ['--require', `${dist}/eh-preload.cjs`, `${dist}/sidecar.js`];
    this.initLine =
      JSON.stringify({
        type: 'start',
        posixRoot: cwd,
        extensionsDir: toAbs(extensionsDir),
        stateDir: dirs.stateDir,
        trusted: dto?.trusted ?? false,
        disabledExtensionIds: dto?.disabledExtensionIds ?? [],
        urlRewrites: dto?.urlRewrites ?? [],
        quality,
      }) + '\n';

    let finish!: () => void;
    const reached = new Promise<void>(resolve => {
      finish = resolve;
    });
    this.finishStart = finish;

    const spawn = this.spawnAdapter ?? nativeSpawn;
    try {
      this.spawnedAt = Date.now();
      const child = await Promise.resolve(
        spawn({
          execPath,
          args,
          cwd,
          onStdout: line => this.onStdout(line, finish, extractMs),
          onExit: code => {
            if (this.state === 'stopped' || this.child !== child) {
              finish();
              return;
            }
            this.markCrashed(code, `exited (${code})${this.lastLine ? `: ${this.lastLine}` : ''}`);
            this.scheduleRestart();
            finish();
          },
        }),
      );
      if (gen !== this.generation) {
        child.kill(); // stopped while spawning
        finish();
        return this.getStatus();
      }
      this.child = child;
      if (this.child.pid != null && this.pid == null) {
        this.pid = this.child.pid;
      }
      this.startTimer = setTimeout(() => {
        if (this.state !== 'starting') {
          return;
        }
        this.child?.kill();
        this.markCrashed(1, `no Initialized within ${START_TIMEOUT_MS / 1000} s`);
        this.scheduleRestart();
        finish();
      }, START_TIMEOUT_MS);
    } catch (err) {
      this.markCrashed(1, err instanceof Error ? err.message : String(err));
      finish();
    }

    await reached;
    return this.getStatus();
  }

  private scheduleRestart(): void {
    if (this.readyAt && Date.now() - this.readyAt >= HEALTHY_UPTIME_MS) {
      this.restarts = 0; // a host that ran healthy earns a fresh budget
    }
    this.readyAt = 0;
    if (this.restarts >= MAX_AUTO_RESTARTS) {
      console.log(`[eh] crashed ${MAX_AUTO_RESTARTS + 1} times, not restarting: ${this.lastError}`);
      return;
    }
    this.restarts += 1;
    console.log(`[eh] crashed (${this.lastError}), restart ${this.restarts}/${MAX_AUTO_RESTARTS}`);
    clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      if (this.state === 'crashed') {
        void this.boot();
      }
    }, RESTART_DELAY_MS);
  }

  private onStdout(line: string, finish: () => void, extractMs: number): void {
    if (isReady(line)) {
      queueMicrotask(() => {
        if (this.child?.write) {
          this.child.write(this.initLine);
        } else {
          this.markReady(line);
          finish();
        }
      });
      return;
    }
    this.dispatchSidecar(line);
    if (this.state === 'starting' && isInitialized(line)) {
      clearTimeout(this.startTimer);
      this.markReady(line);
      const disabled = this.lastDto?.disabledExtensionIds ?? [];
      if (JSON.stringify(disabled) !== JSON.stringify(JSON.parse(this.initLine).disabledExtensionIds)) {
        this.deltaExtensions(disabled); // enable/disable while it was starting
      }
      console.log(`[eh] ready in ${Date.now() - this.spawnedAt} ms after extraction (extract ${extractMs} ms)`);
      finish();
    }
  }

  private dispatchSidecar(line: string): void {
    const msg = parseLine(line);
    if (!msg) {
      // Not protocol: a stack trace or Node error. The last one names the crash.
      this.lastLine = line.slice(0, 300);
      console.log(`[eh] ${line}`);
      return;
    }
    if (msg.type === 'log' && typeof msg.text === 'string') {
      console.log(`[eh] ${msg.text}`);
      return;
    }
    if (msg.type === 'activated' && typeof msg.id === 'string') {
      console.log(`[eh] activated ${msg.id}`);
      this.activated.add(msg.id.toLowerCase());
      return;
    }
    if (msg.type === 'commands' && Array.isArray(msg.items)) {
      // Only ids the sidecar added: an extension may not replace or delete a host command.
      for (const id of Array.isArray(msg.removed) ? msg.removed.map(String) : []) {
        if (this.contributed.delete(id)) {
          removeCommand(id);
        }
      }
      for (const cmd of msg.items as Array<{id?: unknown; title?: unknown; extensionId?: unknown}>) {
        if (typeof cmd.id === 'string' && typeof cmd.title === 'string' && (this.contributed.has(cmd.id) || !hasCommand(cmd.id))) {
          const id = cmd.id;
          const extensionId = typeof cmd.extensionId === 'string' ? cmd.extensionId : undefined;
          this.contributed.add(id);
          contributeCommand({id, title: cmd.title}, async () => {
            if (extensionId) {
              userActed(extensionId);
            }
            return this.invokeMainThread('executeContributedCommand', id);
          });
        }
      }
      return;
    }
    if (msg.type === 'diagnostics' && typeof msg.uri === 'string' && Array.isArray(msg.items)) {
      this.diagnosed.add(msg.uri);
      this.hooks?.onDiagnostics?.(msg.uri, msg.items as MarkerDTO[]);
      return;
    }
    if (msg.type === 'providers' && Array.isArray(msg.items)) {
      this.hooks?.onProviders?.(msg.items as ProviderDTO[]);
      return;
    }
    if (msg.type === 'decorations' && Array.isArray(msg.items)) {
      this.hooks?.onDecorations?.(msg.items as DecorationDTO[]);
      return;
    }
    if (msg.type === 'output' && typeof msg.name === 'string' && typeof msg.text === 'string') {
      this.hooks?.onOutput?.(msg.name, msg.text);
      return;
    }
    if (msg.type === 'textSearchResults' || msg.type === 'textSearchDone') {
      this.hooks?.onTextSearch?.(msg as {type: string});
      return;
    }
    if (typeof msg.type === 'string' && msg.type.startsWith('webview')) {
      this.hooks?.onWebview?.(msg as {type: string});
      return;
    }
    if (typeof msg.type === 'string' && msg.type.startsWith('treeView')) {
      this.hooks?.onTreeView?.(msg as {type: string});
      return;
    }
    if (msg.type === 'statusEntry' || msg.type === 'statusEntryDispose') {
      this.hooks?.onStatusEntry?.(msg as {type: string});
      return;
    }
    if (msg.type === 'hostRequest' && typeof msg.id === 'number' && typeof msg.name === 'string') {
      void this.answerHostRequest(msg.id, msg.name, msg.args);
      return;
    }
    if (msg.type === 'rpcResult' || msg.type === 'rpcError') {
      this.settleRpc(msg);
    }
  }

  private async answerHostRequest(id: number, name: string, args: unknown): Promise<void> {
    const child = this.child;
    let reply: string;
    try {
      const handler = this.hostHandlers.get(name);
      if (!handler) {
        throw new Error(`no host handler for ${name}`);
      }
      reply = JSON.stringify({type: 'hostResult', id, result: await handler(args)});
    } catch (err) {
      reply = JSON.stringify({type: 'hostError', id, message: err instanceof Error ? err.message : String(err)});
    }
    if (this.child !== child) {
      return; // that host is gone; a restarted sidecar never asked
    }
    try {
      child?.write?.(reply + '\n');
    } catch (err) {
      console.log(`[eh] hostRequest reply failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private callRpc(name: string, args?: unknown): Promise<unknown> {
    if (this.state !== 'ready' || !this.child?.write) {
      return Promise.resolve(rpcClosed(name));
    }
    const id = ++this.rpcSeq;
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(rpcClosed(name));
      }, name === 'resolveWebviewView' || name === 'openCustomEditor' || name === 'treeChildren' ? RESOLVE_VIEW_TIMEOUT_MS : name === 'provideRenameEdits' || name === 'applyCodeAction' || name === 'runCodeLens' || name === 'runInlineCompletion' ? RENAME_TIMEOUT_MS : name === 'agentGuide' ? GUIDE_TIMEOUT_MS : RPC_TIMEOUT_MS);
      this.pending.set(id, {
        resolve: value => {
          clearTimeout(timer);
          resolve(value);
        },
        timer,
      });
      this.child?.write?.(JSON.stringify({type: 'rpc', id, name, args}) + '\n');
    });
  }

  private settleRpc(msg: SidecarMsg): void {
    if (typeof msg.id !== 'number') {
      return;
    }
    const pending = this.pending.get(msg.id);
    if (!pending) {
      return;
    }
    this.pending.delete(msg.id);
    if (msg.type === 'rpcError' || msg.error) {
      console.log(`[eh] rpc failed: ${String(msg.error)}`);
      pending.resolve(undefined);
      return;
    }
    pending.resolve(msg.result);
  }

  private failPending(): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.resolve(undefined);
    }
    this.pending.clear();
  }

  private markReady(line: string): void {
    const fromLine = handshakePid(line);
    if (fromLine != null) {
      this.pid = fromLine;
    }
    this.state = 'ready';
    this.lastError = undefined;
    this.noopActivated = true;
    this.readyAt = Date.now();
    this.emitStatus();
  }

  private emitStatus(): void {
    const status = this.getStatus();
    this.statusListeners.forEach(fn => fn(status));
  }

  private clearDiagnostics(): void {
    this.diagnosed.forEach(uri => this.hooks?.onDiagnostics?.(uri, []));
    this.diagnosed.clear();
    this.hooks?.onProviders?.([]);
    this.hooks?.onDecorations?.([]);
  }

  private markCrashed(code: number, error?: string): void {
    this.state = 'crashed';
    this.lastError = error ?? `exited (${code})`;
    this.child = undefined;
    this.clearDiagnostics();
    this.failPending();
    this.emitStatus();
  }
}

function rpcClosed(name: string): unknown {
  if (name === 'provideCompletionItems') {
    return [];
  }
  if (name === 'provideHover') {
    return '';
  }
  return undefined;
}

type SidecarMsg = {
  type?: unknown;
  pid?: unknown;
  id?: unknown;
  uri?: unknown;
  items?: unknown;
  removed?: unknown;
  name?: unknown;
  args?: unknown;
  text?: unknown;
  result?: unknown;
  error?: unknown;
};

function parseLine(line: string): SidecarMsg | null {
  try {
    return JSON.parse(line) as SidecarMsg;
  } catch {
    return null;
  }
}

function isReady(line: string): boolean {
  return parseLine(line)?.type === READY_TYPE;
}

function isInitialized(line: string): boolean {
  return parseLine(line)?.type === INITIALIZED_TYPE;
}

function handshakePid(line: string): number | undefined {
  const pid = parseLine(line)?.pid;
  return typeof pid === 'number' ? pid : undefined;
}

async function resolveExecPath(explicit?: string): Promise<string> {
  if (explicit) {
    return explicit;
  }
  try {
    const found = await loadProc().which('node');
    if (found) {
      return found;
    }
  } catch {
    // fall through
  }
  throw new Error('node execPath missing');
}

export async function nativeSpawn(req: ExtHostSpawnRequest): Promise<ExtHostSpawnHandle> {
  const proc = loadProc();
  if (typeof proc.spawn !== 'function') {
    throw new Error('node execPath missing');
  }
  const spawned = await proc.spawn(req.execPath, req.args, req.cwd);
  // A read returns whatever bytes arrived, so a line can straddle two reads.
  let carry = '';
  let alive = true;
  let reading = false;
  let again = false;
  const deliver = (chunk: string) => {
    const lines = (carry + chunk).split('\n');
    carry = lines.pop() ?? '';
    for (const line of lines) {
      if (line) {
        req.onStdout(line);
      }
    }
  };
  const ended = () => {
    if (!alive) {
      return;
    }
    stop();
    if (carry) {
      req.onStdout(carry);
      carry = '';
    }
    req.onExit(1);
  };
  // Never two reads at once; an event that arrives during a pass causes one more.
  const drain = async () => {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    do {
      again = false;
      let chunk: string;
      do {
        try {
          chunk = await proc.read(spawned.id);
        } catch {
          ended();
          return;
        }
        if (chunk) {
          deliver(chunk);
        }
      } while (alive && chunk);
    } while (alive && again);
    reading = false;
  };
  // Native says when unread output appears: JavaScript timers stop while the app is in the background.
  const {DeviceEventEmitter} = require('react-native') as typeof import('react-native');
  const output = DeviceEventEmitter.addListener('brcodeOutput', (id: string) => {
    if (id === spawned.id) {
      void drain();
    }
  });
  const stop = () => {
    alive = false;
    output.remove();
  };
  void drain(); // what came before the listener
  return {
    pid: spawned.pid,
    write(data: string) {
      proc.write(spawned.id, data).catch(() => {});
    },
    kill() {
      stop();
      proc.kill(spawned.id).catch(() => {});
    },
  };
}

async function prepareSidecar(): Promise<string> {
  const proc = loadProc();
  // A JS bundle from Metro can run against an older APK without prepareEh.
  return typeof proc.prepareEh === 'function' ? proc.prepareEh() : '';
}

/** KTD22: filesDir/extensions and filesDir/eh (storage, logs, socket); '' without the native module. */
export function extHostDirs(): {extensionsDir: string; stateDir: string} {
  try {
    const dirs = require('../../specs/NativeBRCoreApp').default.appDirs() as {appRoot: string; extensionsPath: string};
    return {extensionsDir: dirs.extensionsPath, stateDir: `${dirs.appRoot}/eh`};
  } catch {
    return {extensionsDir: '', stateDir: ''};
  }
}

function loadProc(): ProcSpec {
  return require('../../specs/NativeBRCoreProc').default;
}

/** Called after bootServices(). Does not start the sidecar. */
export function registerExtHost(): void {
  getServices().register(IExtHostService, new ExtHostSupervisor());
}
