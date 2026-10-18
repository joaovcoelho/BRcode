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
//   -> {type:'commands', items}                    contributed commands of the runnable extensions
//   -> {type:'initialized', pid, socket, ms, ...}  vendor host Initialized, config + workspace sent
//   <- {type:'rpc', id, name, args}  -> {type:'rpcResult'|'rpcError', id, ...}
//   <- {type:'document', ...} -> {type:'diagnostics'|'output', ...}   see features.ts
//   -> {type:'log', text} / {type:'activated', id}
// Vendor side: PersistentProtocol + RPCProtocol over a unix socket under stateDir/run, to a
// forked extensionHostProcess that inherits our execArgv (the KTD18 platform preload).
//
// ponytail: src/sidecar is outside `npm run typecheck` (vendor sources clash with the RN tsconfig);
// esbuild only strips types, so src/sidecar/__tests__/handshake.test.ts is the check.

import * as cp from 'child_process';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import {fileURLToPath} from 'url';
import {VSBuffer} from '../../vendor/vscode/src/vs/base/common/buffer.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {PersistentProtocol} from '../../vendor/vscode/src/vs/base/parts/ipc/common/ipc.net.js';
import {NodeSocket} from '../../vendor/vscode/src/vs/base/parts/ipc/node/ipc.net.js';
import {ExtHostContext, MainContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import {isMessageOfType, MessageType} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/extensionHostProtocol.js';
import {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';
import {featureHandlers, isFeatureRequest, learnLanguages, provide, syncDocument} from './features.js';
import {createActors} from './mainThread.js';

export type StartDTO = {
  type: 'start';
  /** Absolute POSIX path of the open workspace: the only folder the host sees. */
  posixRoot: string;
  name?: string;
  /** Absolute; filesDir/extensions on device (KTD22). */
  extensionsDir: string;
  /** Absolute; filesDir/eh on device: storage, logs, and run/ for the socket. */
  stateDir: string;
  /** Untrusted: restricted mode, extensions with a `main` are not activated. */
  trusted: boolean;
  disabledExtensionIds: string[];
  quality?: string;
};

type Json = Record<string, unknown>;

const DIST = path.dirname(fileURLToPath(import.meta.url));
const t0 = Date.now();
const commands = new Set<string>();
let rpc: RPCProtocol | undefined;
let host: cp.ChildProcess | undefined;

function emit(msg: Json): void {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function log(text: string): void {
  emit({type: 'log', text: text.length > 2000 ? text.slice(0, 2000) + '...' : text});
}

function scanExtensions(dto: StartDTO): {runnable: Json[]; restricted: string[]} {
  const disabled = new Set(dto.disabledExtensionIds.map(id => id.toLowerCase()));
  const runnable: Json[] = [];
  const restricted: string[] = [];
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dto.extensionsDir).sort();
  } catch {
    // no extensions installed yet
  }
  for (const entry of entries) {
    if (entry.startsWith('.')) {
      continue; // .staging-* from a VSIX install in progress
    }
    const location = path.join(dto.extensionsDir, entry);
    let pkg: Json;
    try {
      pkg = JSON.parse(fs.readFileSync(path.join(location, 'package.json'), 'utf8'));
    } catch {
      continue;
    }
    if (typeof pkg.name !== 'string') {
      continue;
    }
    const publisher = typeof pkg.publisher === 'string' ? pkg.publisher : 'brcode';
    const id = `${publisher}.${pkg.name}`;
    if (disabled.has(id.toLowerCase())) {
      continue;
    }
    if (!dto.trusted && pkg.main) {
      restricted.push(id);
      continue;
    }
    runnable.push({
      ...pkg,
      publisher,
      version: typeof pkg.version === 'string' ? pkg.version : '0.0.0',
      engines: pkg.engines ?? {vscode: '*'},
      identifier: {value: id, _lower: id.toLowerCase()},
      extensionLocation: URI.file(location).toJSON(),
      isBuiltin: false,
      isUserBuiltin: false,
      isUnderDevelopment: false,
      targetPlatform: 'undefined',
      preRelease: false,
    });
  }
  return {runnable, restricted};
}

function contributedCommands(runnable: Json[]): Array<{id: string; title: string}> {
  const out: Array<{id: string; title: string}> = [];
  for (const ext of runnable) {
    const list = (ext.contributes as {commands?: unknown} | undefined)?.commands;
    for (const raw of Array.isArray(list) ? list : []) {
      if (raw && typeof raw.command === 'string' && typeof raw.title === 'string') {
        // ponytail: %nls% titles stay as keys until U8 resolves package.nls.json.
        out.push({id: raw.command, title: typeof raw.category === 'string' ? `${raw.category}: ${raw.title}` : raw.title});
      }
    }
  }
  return out;
}

function initData(dto: StartDTO, runnable: Json[], workspaceId: string, name: string): Json {
  const file = (p: string) => URI.file(p).toJSON();
  const version = JSON.parse(fs.readFileSync(path.join(DIST, 'package.json'), 'utf8')).version;
  return {
    version,
    quality: dto.quality,
    parentPid: 0, // the host exits when our socket closes; no native watchdog on Android
    environment: {
      isExtensionDevelopmentDebug: false,
      appName: 'BRcode',
      appHost: 'brcode',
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
      allExtensions: runnable,
      myExtensions: runnable.map(e => e.identifier),
      activationEvents: Object.fromEntries(
        runnable.map(e => [(e.identifier as {value: string}).value, Array.isArray(e.activationEvents) ? e.activationEvents : []]),
      ),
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

const emptyModel = () => ({contents: {}, keys: [], overrides: []});

function startRpc(protocol: PersistentProtocol, dto: StartDTO, workspaceId: string, name: string): RPCProtocol {
  const r = new RPCProtocol(protocol);
  const actor = createActors({log, commands, onActivated: id => emit({type: 'activated', id}), extra: featureHandlers(emit)});
  for (const id of Object.values(MainContext)) {
    r.set(id, actor(id.sid) as never);
  }
  r.getProxy(ExtHostContext.ExtHostConfiguration).$initializeConfiguration({
    defaults: emptyModel(),
    policy: emptyModel(),
    application: emptyModel(),
    userLocal: emptyModel(),
    userRemote: emptyModel(),
    workspace: emptyModel(),
    folders: [],
    configurationScopes: [],
  });
  // ponytail: the host only sees the open workspace, but nothing stops extension code from reading
  // other workspaces under filesDir; real isolation needs an Android isolatedProcess (deferred).
  r.getProxy(ExtHostContext.ExtHostWorkspace).$initializeWorkspace(
    {id: workspaceId, name, folders: [{uri: URI.file(dto.posixRoot).toJSON(), name, index: 0}]},
    dto.trusted,
  );
  return r;
}

function start(dto: StartDTO): void {
  const name = dto.name || path.basename(dto.posixRoot);
  const workspaceId = path.basename(dto.posixRoot);
  const {runnable, restricted} = scanExtensions(dto);
  learnLanguages(runnable);
  emit({type: 'commands', items: contributedCommands(runnable)});
  if (restricted.length) {
    log(`restricted mode: not activating ${restricted.join(', ')} until the folder is trusted`);
  }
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
        rpc = startRpc(protocol, dto, workspaceId, name);
        emit({
          type: 'initialized',
          pid: host?.pid,
          socket: socketPath,
          ms: Date.now() - t0,
          extensions: runnable.length,
          restricted: restricted.length,
        });
      }
    });
    server.close(); // one host per sidecar
  });
  server.listen(socketPath, () => {
    host = cp.fork(path.join(DIST, 'out', 'bootstrap-fork.js'), ['--type=extensionHost', '--skipWorkspaceStorageLock'], {
      cwd: dto.posixRoot,
      env: {
        ...process.env,
        VSCODE_ESM_ENTRYPOINT: 'vs/workbench/api/node/extensionHostProcess',
        VSCODE_EXTHOST_IPC_HOOK: socketPath,
        VSCODE_HANDLES_UNCAUGHT_ERRORS: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    for (const stream of [host.stdout, host.stderr]) {
      stream?.setEncoding('utf8');
      stream?.on('data', (chunk: string) => chunk.split('\n').filter(Boolean).forEach(line => log(`host: ${line}`)));
    }
    host.on('exit', (code, signal) => {
      log(`extension host exited (${code ?? signal})`);
      process.exit(1);
    });
  });
}

async function handleRpc(msg: {id: number; name: string; args?: unknown}): Promise<void> {
  try {
    if (!rpc) {
      throw new Error('extension host not ready');
    }
    if (isFeatureRequest(msg.name)) {
      emit({type: 'rpcResult', id: msg.id, result: (await provide(rpc, msg.name, msg.args as never)) ?? null});
      return;
    }
    if (msg.name !== 'executeContributedCommand') {
      // ponytail: the shim-era RPC names (tasks, tests, debug, formatting) answer empty for now.
      emit({type: 'rpcResult', id: msg.id, result: null});
      return;
    }
    const id = typeof msg.args === 'string' ? msg.args : String((msg.args as {id?: unknown})?.id);
    await rpc.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(`onCommand:${id}`, 0 /* ActivationKind.Normal */);
    const result = await rpc.getProxy(ExtHostContext.ExtHostCommands).$executeContributedCommand(id);
    emit({type: 'rpcResult', id: msg.id, result: result === undefined ? null : result});
  } catch (err) {
    emit({type: 'rpcError', id: msg.id, error: err instanceof Error ? err.message : String(err)});
  }
}

function onLine(line: string): void {
  let msg: {type?: unknown; id?: unknown; name?: unknown; args?: unknown};
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.type === 'start' && !host) {
    start(msg as StartDTO);
  } else if (msg.type === 'document' && rpc) {
    const d = msg as {uri?: unknown; text?: unknown; versionId?: unknown};
    if (typeof d.uri === 'string' && typeof d.text === 'string') {
      syncDocument(rpc, d.uri, d.text, typeof d.versionId === 'number' ? d.versionId : undefined);
    }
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
  host?.kill();
  process.exit(0);
});
emit({type: 'VSCODE_EXTHOST_IPC_READY', pid: process.pid});
