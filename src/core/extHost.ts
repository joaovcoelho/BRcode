/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createDecorator, getServices} from './instantiation';
import {asFileUri, toAbs} from './files';
import type {MarkerDTO} from './markers';
import {getPublishedIdentity} from './workspace';

export type ExtHostStartDTO = {
  posixRoot: string;
  execPath: string;
  quality: 'stable';
  extensionsDir: string;
  disabledExtensionIds?: string[];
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

export type ExtHostSpawnAdapter = (
  req: ExtHostSpawnRequest,
) => ExtHostSpawnHandle | Promise<ExtHostSpawnHandle>;

export type SidecarHooks = {
  onDiagnostics?: (uri: string, items: MarkerDTO[]) => void;
  onOutput?: (name: string, text: string) => void;
};

const LANG_METHODS = new Set([
  'provideCompletionItems',
  'provideHover',
  'provideDefinition',
  'provideDocumentFormattingEdits',
]);

const RPC_METHODS = new Set([
  ...LANG_METHODS,
  'debugLaunch',
  'executeContributedCommand',
  'listContributedTasks',
  'listTests',
  'runTest',
]);

const RPC_TIMEOUT_MS = 2000;

export interface IExtHostService {
  start(dto?: Partial<ExtHostStartDTO>): Promise<ExtHostStatusDTO>;
  stop(): Promise<void>;
  getStatus(): ExtHostStatusDTO;
  invokeMainThread(name: string, args?: unknown): Promise<unknown>;
  setSpawn(spawn: ExtHostSpawnAdapter | undefined): void;
  setHooks(hooks: SidecarHooks | undefined): void;
  isNoopActivated(): boolean;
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

  setSpawn(spawn: ExtHostSpawnAdapter | undefined): void {
    this.spawnAdapter = spawn;
  }

  setHooks(hooks: SidecarHooks | undefined): void {
    this.hooks = hooks;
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

  async stop(): Promise<void> {
    this.child?.kill();
    this.child = undefined;
    this.state = 'stopped';
    this.pid = undefined;
    this.lastError = undefined;
    this.noopActivated = false;
    this.failPending();
  }

  async start(dto?: Partial<ExtHostStartDTO>): Promise<ExtHostStatusDTO> {
    if (this.state === 'ready' || this.state === 'starting') {
      return this.getStatus();
    }

    const posixRoot = dto?.posixRoot ?? getPublishedIdentity()?.posixRoot;
    if (!posixRoot) {
      this.state = 'stopped';
      this.lastError = 'posixRoot missing';
      return this.getStatus();
    }

    let execPath: string;
    try {
      execPath = await resolveExecPath(dto?.execPath);
    } catch (err) {
      this.state = 'stopped';
      this.lastError = err instanceof Error ? err.message : String(err);
      return this.getStatus();
    }

    const cwd = toAbs(posixRoot);
    const quality: ExtHostStartDTO['quality'] = 'stable';
    const extensionsDir = dto?.extensionsDir ?? `${asFileUri(cwd).replace(/\/$/, '')}/.brcode/ext`;
    const bootstrap = sibling(execPath, 'eh-bootstrap.js');
    this.initLine =
      JSON.stringify(
        buildInitData({
          posixRoot,
          quality,
          extensionsDir,
          disabledExtensionIds: dto?.disabledExtensionIds ?? [],
        }),
      ) + '\n';

    this.state = 'starting';
    this.lastError = undefined;
    this.pid = undefined;
    this.noopActivated = false;

    let finish!: () => void;
    const reached = new Promise<void>(resolve => {
      finish = resolve;
    });

    const spawn = this.spawnAdapter ?? nativeSpawn;
    try {
      this.child = await Promise.resolve(
        spawn({
          execPath,
          args: [bootstrap, quality, extensionsDir],
          cwd,
          onStdout: line => this.onStdout(line, finish),
          onExit: code => {
            if (this.state === 'stopped') {
              finish();
              return;
            }
            this.markCrashed(code);
            finish();
          },
        }),
      );
      if (this.child.pid != null && this.pid == null) {
        this.pid = this.child.pid;
      }
    } catch (err) {
      this.markCrashed(1, err instanceof Error ? err.message : String(err));
      finish();
    }

    await reached;
    return this.getStatus();
  }

  private onStdout(line: string, finish: () => void): void {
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
      this.markReady(line);
      finish();
    }
  }

  private dispatchSidecar(line: string): void {
    const msg = parseLine(line);
    if (!msg) {
      return;
    }
    if (msg.type === 'diagnostics' && typeof msg.uri === 'string' && Array.isArray(msg.items)) {
      this.hooks?.onDiagnostics?.(msg.uri, msg.items as MarkerDTO[]);
      return;
    }
    if (msg.type === 'output' && typeof msg.name === 'string' && typeof msg.text === 'string') {
      this.hooks?.onOutput?.(msg.name, msg.text);
      return;
    }
    if (msg.type === 'rpcResult' || msg.type === 'rpcError') {
      this.settleRpc(msg);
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
      }, RPC_TIMEOUT_MS);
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
  }

  private markCrashed(code: number, error?: string): void {
    this.state = 'crashed';
    this.lastError = error ?? `exited (${code})`;
    this.child = undefined;
    this.failPending();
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
  name?: unknown;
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

function sibling(execPath: string, name: string): string {
  const cut = Math.max(execPath.lastIndexOf('/'), execPath.lastIndexOf('\\'));
  if (cut < 0) {
    return name;
  }
  return `${execPath.slice(0, cut)}/${name}`;
}

function buildInitData(dto: {
  posixRoot: string;
  quality: string;
  extensionsDir: string;
  disabledExtensionIds: string[];
}): Record<string, unknown> {
  const abs = toAbs(dto.posixRoot);
  const file = (p: string) => ({scheme: 'file', path: p});
  return {
    version: '1.133.0',
    quality: dto.quality,
    parentPid: 0,
    environment: {
      isExtensionDevelopmentDebug: false,
      appName: 'BRcode',
      appHost: 'brcode',
      appLanguage: 'en',
      isExtensionTelemetryLoggingOnly: false,
      appUriScheme: 'brcode',
      globalStorageHome: file(`${abs}/.brcode/globalStorage`),
      workspaceStorageHome: file(`${abs}/.brcode/workspaceStorage`),
    },
    workspace: {id: 'brcode', name: 'workspace'},
    extensions: {
      versionId: 1,
      allExtensions: [],
      activationEvents: {},
      myExtensions: [],
    },
    telemetryInfo: {
      sessionId: '0',
      machineId: '0',
      sqmId: '0',
      devDeviceId: '0',
      firstSessionDate: '0',
    },
    logLevel: 2,
    loggers: [],
    logsLocation: file(`${abs}/.brcode/logs`),
    autoStart: true,
    remote: {isRemote: false, authority: undefined, connectionData: null},
    consoleForward: {includeStack: false, logNative: false},
    uiKind: 2,
    brcodeDisabled: dto.disabledExtensionIds,
  };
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

async function nativeSpawn(req: ExtHostSpawnRequest): Promise<ExtHostSpawnHandle> {
  const proc = loadProc();
  if (typeof proc.spawn !== 'function') {
    throw new Error('node execPath missing');
  }
  const spawned = await proc.spawn(req.execPath, req.args, req.cwd);
  let alive = true;
  const pump = setInterval(() => {
    if (!alive) {
      return;
    }
    proc.read(spawned.id).then(
      chunk => {
        if (!chunk) {
          return;
        }
        for (const line of chunk.split('\n')) {
          if (line) {
            req.onStdout(line);
          }
        }
      },
      () => {
        if (!alive) {
          return;
        }
        alive = false;
        clearInterval(pump);
        req.onExit(1);
      },
    );
  }, 40);
  return {
    pid: spawned.pid,
    write(data: string) {
      proc.write(spawned.id, data).catch(() => {});
    },
    kill() {
      alive = false;
      clearInterval(pump);
      proc.kill(spawned.id).catch(() => {});
    },
  };
}

function loadProc(): {
  which(name: string): Promise<string>;
  execFile(
    file: string,
    args: readonly string[],
    cwd: string,
  ): Promise<{stdout: string; stderr: string; exitCode: number}>;
  spawn?(
    file: string,
    args: readonly string[],
    cwd: string,
  ): Promise<{id: string; pid: number}>;
  write?(id: string, data: string): Promise<void>;
  read?(id: string): Promise<string>;
  kill?(id: string): Promise<void>;
} {
  return require('../../specs/NativeBRCoreProc').default;
}

/** Called after bootServices(). Does not start the sidecar. */
export function registerExtHost(): void {
  getServices().register(IExtHostService, new ExtHostSupervisor());
}
