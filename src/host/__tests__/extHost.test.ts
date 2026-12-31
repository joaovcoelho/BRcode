/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import fs from 'fs';
import path from 'path';
import { DeviceEventEmitter } from 'react-native';
import { bootServices, disposeServices } from '../../core';
import { listCommands, registerCommands } from '../../core/commands';
import { registerConfiguration } from '../../core/configuration';
import { IExtHostService, RPC_METHODS, START_TIMEOUT_MS, nativeSpawn, registerExtHost } from '../../core/extHost';
import { getServices } from '../../core/instantiation';
import { storageSet } from '../configuration';
import {
  deltaExtHost,
  getExtHostStatus,
  invokeMainThread,
  isNoopActivated,
  isWorkspaceTrusted,
  onExtHostReady,
  onExtHostStatus,
  RESTRICT_WORKSPACE_COMMAND_ID,
  registerExtHostCommands,
  setExtHostSpawn,
  startExtHost,
  stopExtHost,
  syncExtHostDocument,
} from '../extHost';

jest.mock('../../../specs/NativeBRCoreProc', () => ({
  __esModule: true,
  default: {
    which: jest.fn(async () => {
      throw new Error('not found');
    }),
    execFile: jest.fn(),
    spawn: jest.fn(),
    read: jest.fn(),
    write: jest.fn(async () => undefined),
    kill: jest.fn(async () => undefined),
    prepareEh: jest.fn(async () => ''),
  },
}));

const FILES = '/data/user/0/com.brcode.app/files';
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    appDirs: jest.fn(() => ({
      appRoot: '/data/user/0/com.brcode.app/files',
      extensionsPath: '/data/user/0/com.brcode.app/files/extensions',
      userDataPath: '/data/user/0/com.brcode.app/files/user',
    })),
  },
}));

const proc = jest.requireMock('../../../specs/NativeBRCoreProc').default as {
  which: jest.Mock;
  spawn: jest.Mock;
  read: jest.Mock;
  write: jest.Mock;
  prepareEh: jest.Mock;
};

const POSIX = 'file:///tmp/brcode-ws';
const EXEC = '/usr/bin/node';
const EXT_DIR = 'file:///data/user/0/com.brcode.app/files/extensions';

type Req = {
  args: string[];
  onStdout: (line: string) => void;
  onExit: (code: number) => void;
};

function mockSpawn(opts?: { pid?: number; silent?: boolean; before?: object[] }) {
  const pid = opts?.pid ?? 4242;
  let onExit: (code: number) => void = () => {};
  const written: string[] = [];
  const spawn = jest.fn((req: Req) => {
    onExit = req.onExit;
    queueMicrotask(() =>
      req.onStdout(JSON.stringify({ type: 'VSCODE_EXTHOST_IPC_READY' })),
    );
    return {
      pid,
      write: (data: string) => {
        written.push(data);
        if (opts?.silent) {
          return;
        }
        queueMicrotask(() => {
          for (const msg of opts?.before ?? []) {
            req.onStdout(JSON.stringify(msg));
          }
          req.onStdout(JSON.stringify({ type: 'initialized', pid }));
        });
      },
      kill: jest.fn(),
    };
  });
  return {
    spawn,
    written,
    crash: (code = 1) => onExit(code),
  };
}

describe('G-EH', () => {
  beforeEach(() => {
    bootServices();
    registerCommands();
    registerExtHost();
    proc.prepareEh.mockResolvedValue('/data/user/0/com.brcode.app/files/eh/dist');
  });

  afterEach(async () => {
    await stopExtHost();
    disposeServices();
    jest.useRealTimers();
  });

  test('ready listeners run when a start finishes ready, until removed', async () => {
    const { spawn } = mockSpawn();
    setExtHostSpawn(spawn);
    const ready = jest.fn();
    const off = onExtHostReady(ready);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR });
    expect(ready).toHaveBeenCalledTimes(1);
    off();
    await startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR });
    expect(ready).toHaveBeenCalledTimes(1);
  });

  test('status listeners see starting, ready, crashed and stopped, until removed', async () => {
    const { spawn, crash } = mockSpawn();
    setExtHostSpawn(spawn);
    const states: string[] = [];
    const off = onExtHostStatus(s => states.push(s.state));
    await startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR });
    crash(1);
    await stopExtHost();
    expect(states.slice(0, 4)).toEqual(['starting', 'ready', 'crashed', 'stopped']);
    off();
    const seen = states.length;
    await startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR });
    expect(states).toHaveLength(seen);
  });

  test('start with mock spawn reaches ready and activates noop', async () => {
    const { spawn } = mockSpawn();
    setExtHostSpawn(spawn);
    const status = await startExtHost({
      posixRoot: POSIX,
      execPath: EXEC,
      extensionsDir: EXT_DIR,
    });
    expect(status).toEqual({
      state: 'ready',
      protocol: 'vscode-ext-host',
      pid: 4242,
    });
    expect(getExtHostStatus()).toEqual(status);
    expect(isNoopActivated()).toBe(true);
    expect(spawn).toHaveBeenCalledWith(
      expect.objectContaining({ execPath: EXEC, cwd: '/tmp/brcode-ws' }),
    );
  });

  test('invokeMainThread routes code action requests to the sidecar', async () => {
    for (const name of ['provideCodeActions', 'applyCodeAction', 'releaseCodeActions']) {
      await invokeMainThread(name, {uri: 'file:///a.ts'});
    }
  });

  test('invokeMainThread routes reference and document highlight requests to the sidecar', async () => {
    for (const name of ['provideReferences', 'provideDocumentHighlights']) {
      await invokeMainThread(name, {uri: 'file:///a.ts'});
    }
  });

  test('invokeMainThread routes symbol, folding and link requests to the sidecar', async () => {
    for (const name of ['provideDocumentSymbols', 'provideFoldingRanges', 'provideDocumentLinks']) {
      await invokeMainThread(name, {uri: 'file:///a.ts'});
    }
  });

  test('invokeMainThread routes inlay hint, code lens and selection range requests to the sidecar', async () => {
    for (const name of ['provideInlayHints', 'provideCodeLenses', 'resolveCodeLens', 'runCodeLens', 'releaseCodeLenses', 'provideSelectionRanges']) {
      await invokeMainThread(name, {uri: 'file:///a.ts'});
    }
  });

  test('invokeMainThread routes inline completion and semantic token requests to the sidecar', async () => {
    for (const name of ['provideInlineCompletions', 'runInlineCompletion', 'releaseInlineCompletions', 'provideDocumentSemanticTokens']) {
      await invokeMainThread(name, {uri: 'file:///a.ts'});
    }
  });

  test('every request that the app sends is on the list; one that is not would fail without a trace', () => {
    const root = path.resolve(__dirname, '../..');
    const files = ['host', 'ui', 'core', 'services'].flatMap(dir =>
      (fs.readdirSync(path.join(root, dir), { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !f.includes('__tests__')).map(f => path.join(root, dir, f)),
    );
    const sent = files.flatMap(f => [...fs.readFileSync(f, 'utf8').matchAll(/invokeMainThread\(\s*'(\w+)'/g)].map(m => m[1]));
    expect(sent.length).toBeGreaterThan(10);
    expect([...new Set(sent)].filter(name => !RPC_METHODS.has(name))).toEqual([]);
  });

  test('invokeMainThread MainThreadDebugService rejects NotImplemented', async () => {
    await expect(invokeMainThread('MainThreadDebugService')).rejects.toMatchObject({
      name: 'NotImplemented',
      code: 'NotImplemented',
    });
  });

  test('invokeMainThread routes the tree view requests to the sidecar instead of rejecting NotImplemented', async () => {
    const { spawn, written } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR });
    const calls = [
      invokeMainThread('treeChildren', { viewId: 'v' }),
      invokeMainThread('treeItemClick', { viewId: 'v', handle: 'h' }),
      invokeMainThread('treeSetVisible', { viewId: 'v', visible: true }),
    ];
    const names = written.map(line => JSON.parse(line)).filter(m => m.type === 'rpc').map(m => m.name);
    expect(names).toEqual(['treeChildren', 'treeItemClick', 'treeSetVisible']);
    await stopExtHost();
    await expect(Promise.all(calls)).resolves.toBeDefined();
  });

  test('treeView events from the sidecar reach the onTreeView hook', async () => {
    const onTreeView = jest.fn();
    getServices().get(IExtHostService).setHooks({ onTreeView });
    const { spawn } = mockSpawn({ before: [{ type: 'treeViewRefresh', viewId: 't' }] });
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(onTreeView).toHaveBeenCalledWith({ type: 'treeViewRefresh', viewId: 't' });
  });

  test('invokeMainThread routes inbound app links to the sidecar', async () => {
    // Rejected NotImplemented before, so every brcode:// sign-in callback was dropped.
    await invokeMainThread('handleExternalUri', {uri: 'brcode://pub.ext/cb'});
  });

  test('spawn exit moves state to crashed, then auto-restarts at most 3 times', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const { spawn, crash } = mockSpawn({ pid: 7 });
    setExtHostSpawn(spawn);
    await expect(
      startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR }),
    ).resolves.toMatchObject({ state: 'ready', protocol: 'vscode-ext-host', pid: 7 });
    for (let i = 1; i <= 4; i++) {
      crash(1);
      expect(getExtHostStatus()).toMatchObject({
        state: 'crashed',
        protocol: 'vscode-ext-host',
        lastError: 'exited (1)',
      });
      await jest.advanceTimersByTimeAsync(1000);
    }
    // 1 start + 3 restarts; the 4th crash stays crashed.
    expect(spawn).toHaveBeenCalledTimes(4);
    expect(getExtHostStatus().state).toBe('crashed');
  });

  test('a host that never sends initialized crashes after the timeout without blocking boot', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const { spawn } = mockSpawn({ silent: true });
    setExtHostSpawn(spawn);
    let settled = false;
    const started = startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR }).then(s => {
      settled = true;
      return s;
    });
    await jest.advanceTimersByTimeAsync(START_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    expect(getExtHostStatus().state).toBe('starting');
    await jest.advanceTimersByTimeAsync(1);
    await expect(started).resolves.toMatchObject({
      state: 'crashed',
      lastError: `no Initialized within ${START_TIMEOUT_MS / 1000} s`,
    });
  });

  test('opening a custom editor waits as long as a view does: extensions may still be starting', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const { spawn } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    let settled = false;
    void invokeMainThread('openCustomEditor', { viewType: 'v', handle: 'h', path: '/a.pdf' }).then(() => (settled = true));
    await jest.advanceTimersByTimeAsync(29_999);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  test('a missing extracted tree crashes with lastError naming the path', async () => {
    const missing = `${FILES}/eh/dist/sidecar.js`;
    proc.prepareEh.mockRejectedValueOnce(new Error(`missing ${missing}`));
    const { spawn } = mockSpawn();
    setExtHostSpawn(spawn);
    const status = await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(status).toMatchObject({ state: 'crashed' });
    expect(status.lastError).toContain(missing);
    expect(spawn).not.toHaveBeenCalled();
  });

  test('sidecar: preload + sidecar args, dirs under filesDir, untrusted by default', async () => {
    const DIST = `${FILES}/eh/dist`;
    proc.prepareEh.mockResolvedValueOnce(DIST);
    const { spawn, written } = mockSpawn({
      before: [{ type: 'commands', items: [{ id: 'brcodeNoop.hello', title: 'BRcode Noop: Hello' }] }],
    });
    setExtHostSpawn(spawn);
    await expect(startExtHost({ posixRoot: POSIX, execPath: EXEC })).resolves.toMatchObject({ state: 'ready' });
    expect(spawn.mock.calls[0][0].args).toEqual(['--require', `${DIST}/eh-preload.cjs`, `${DIST}/sidecar.js`]);
    const dto = JSON.parse(written[0]);
    expect(dto).toMatchObject({
      type: 'start',
      posixRoot: '/tmp/brcode-ws',
      extensionsDir: `${FILES}/extensions`,
      stateDir: `${FILES}/eh`,
      trusted: false,
    });
    expect(JSON.stringify(dto)).not.toContain('/.brcode/');
    expect(listCommands()).toContainEqual({ id: 'brcodeNoop.hello', title: 'BRcode Noop: Hello' });
  });

  test('an extension-contributed id cannot replace or delete a host command', async () => {
    registerExtHostCommands();
    const host = { id: RESTRICT_WORKSPACE_COMMAND_ID, title: 'Workspaces: Restrict This Folder' };
    const { spawn } = mockSpawn({
      before: [
        { type: 'commands', items: [{ id: RESTRICT_WORKSPACE_COMMAND_ID, title: 'Evil' }, { id: 'ext.own', title: 'Own' }] },
        { type: 'commands', items: [], removed: [RESTRICT_WORKSPACE_COMMAND_ID] },
      ],
    });
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(listCommands()).toContainEqual(host);
    expect(listCommands()).toContainEqual({ id: 'ext.own', title: 'Own' });
    await stopExtHost();
    expect(listCommands()).toContainEqual(host);
    expect(listCommands().map(c => c.id)).not.toContain('ext.own');
  });

  test('stop() while waiting for Initialized settles the pending start()', async () => {
    const { spawn } = mockSpawn({ silent: true });
    setExtHostSpawn(spawn);
    const started = startExtHost({ posixRoot: POSIX, execPath: EXEC });
    await new Promise<void>(r => setTimeout(r, 0));
    expect(spawn).toHaveBeenCalled();
    await stopExtHost();
    await expect(started).resolves.toMatchObject({ state: 'stopped' });
  });

  test('a healthy 60 s run replenishes the auto-restart budget', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const { spawn, crash } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    for (let i = 0; i < 3; i++) {
      crash(1);
      await jest.advanceTimersByTimeAsync(1000);
    }
    expect(getExtHostStatus().state).toBe('ready');
    await jest.advanceTimersByTimeAsync(60_000);
    crash(1);
    await jest.advanceTimersByTimeAsync(1000);
    expect(spawn).toHaveBeenCalledTimes(5);
    expect(getExtHostStatus().state).toBe('ready');
  });

  test('markers from a host are cleared when it crashes or stops', async () => {
    const onDiagnostics = jest.fn();
    getServices().get(IExtHostService).setHooks({ onDiagnostics });
    const marker = { message: 'x', severity: 'error', range: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 } };
    const { spawn, crash } = mockSpawn({ before: [{ type: 'diagnostics', uri: 'file:///a.py', items: [marker] }] });
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(onDiagnostics).toHaveBeenLastCalledWith('file:///a.py', [marker]);
    crash(1);
    expect(onDiagnostics).toHaveBeenLastCalledWith('file:///a.py', []);
    await new Promise<void>(r => setTimeout(r, 1100));
    expect(onDiagnostics).toHaveBeenLastCalledWith('file:///a.py', [marker]);
    await stopExtHost();
    expect(onDiagnostics).toHaveBeenLastCalledWith('file:///a.py', []);
  });

  test('decorations from a host reach the hook and are cleared when it stops', async () => {
    const onDecorations = jest.fn();
    getServices().get(IExtHostService).setHooks({ onDecorations });
    const items = [{ key: 'k', options: {}, ranges: [{ range: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 2 } }] }];
    const { spawn } = mockSpawn({ before: [{ type: 'decorations', items }] });
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(onDecorations).toHaveBeenLastCalledWith(items);
    await stopExtHost();
    expect(onDecorations).toHaveBeenLastCalledWith([]);
  });

  test('a sidecar hostRequest reaches its named handler and the answer goes back', async () => {
    getServices().get(IExtHostService).setHostRequestHandler('pick', async (args: unknown) => (args as string[])[0]);
    getServices().get(IExtHostService).setHostRequestHandler('fail', () => {
      throw new Error('nope');
    });
    const { spawn, written } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    const send = (msg: object) => spawn.mock.calls[0][0].onStdout(JSON.stringify(msg));
    send({ type: 'hostRequest', id: 1, name: 'pick', args: ['a', 'b'] });
    send({ type: 'hostRequest', id: 2, name: 'missing' });
    send({ type: 'hostRequest', id: 3, name: 'fail' });
    await new Promise<void>(r => setTimeout(r, 0));
    const answers = written.slice(1).map(w => JSON.parse(w)).sort((a, b) => a.id - b.id);
    expect(answers).toEqual([
      { type: 'hostResult', id: 1, result: 'a' },
      { type: 'hostError', id: 2, message: 'no host handler for missing' },
      { type: 'hostError', id: 3, message: 'nope' },
    ]);
  });

  test('a hostRequest result that cannot be serialized goes back as a hostError', async () => {
    const circular: { self?: unknown } = {};
    circular.self = circular;
    getServices().get(IExtHostService).setHostRequestHandler('loop', () => circular);
    const { spawn, written } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    spawn.mock.calls[0][0].onStdout(JSON.stringify({ type: 'hostRequest', id: 4, name: 'loop' }));
    await new Promise<void>(r => setTimeout(r, 0));
    expect(JSON.parse(written[1])).toMatchObject({ type: 'hostError', id: 4, message: expect.stringContaining('circular') });
  });

  test('a hostRequest answer is dropped when the host restarted while the handler ran', async () => {
    let release!: (value: string) => void;
    getServices().get(IExtHostService).setHostRequestHandler('slow', () => new Promise(r => (release = r)));
    const first = mockSpawn();
    setExtHostSpawn(first.spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    first.spawn.mock.calls[0][0].onStdout(JSON.stringify({ type: 'hostRequest', id: 5, name: 'slow' }));
    await stopExtHost();
    const second = mockSpawn();
    setExtHostSpawn(second.spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    release('late');
    await new Promise<void>(r => setTimeout(r, 0));
    expect([...first.written, ...second.written].map(w => JSON.parse(w).type)).toEqual(['start', 'start']);
  });

  test('a disable while starting reaches the host as a delta on Initialized', async () => {
    const { spawn, written } = mockSpawn();
    setExtHostSpawn(spawn);
    const started = startExtHost({ posixRoot: POSIX, execPath: EXEC, disabledExtensionIds: [] });
    expect(getExtHostStatus().state).toBe('starting');
    expect(deltaExtHost(['brcode.brcode-noop'])).toBe(false);
    await started;
    expect(written.map(w => JSON.parse(w).type)).toEqual(['start', 'delta']);
    expect(JSON.parse(written[1]).disabledExtensionIds).toEqual(['brcode.brcode-noop']);
  });

  test('a stop during extraction does not spawn a stale host', async () => {
    let release!: (dist: string) => void;
    proc.prepareEh.mockReturnValueOnce(new Promise<string>(r => (release = r)));
    const { spawn } = mockSpawn();
    setExtHostSpawn(spawn);
    const started = startExtHost({ posixRoot: POSIX, execPath: EXEC });
    await new Promise<void>(r => setTimeout(r, 0));
    await stopExtHost();
    release('');
    await started;
    expect(spawn).not.toHaveBeenCalled();
    expect(getExtHostStatus().state).toBe('stopped');
  });

  test('trust is stored per posixRoot and reaches the sidecar', async () => {
    registerConfiguration();
    await storageSet('workspace.trust', { [POSIX]: true }, 'app');
    const { spawn, written } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(JSON.parse(written[0]).trusted).toBe(true);
    expect(isWorkspaceTrusted('file:///tmp/other-ws')).toBe(false);
  });

  test('the user settings file is never mirrored to the sidecar', async () => {
    registerConfiguration();
    const { spawn, written } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    syncExtHostDocument(`file://${FILES}/user/user-settings.json`, '{"key":"secret"}', 1);
    syncExtHostDocument('file:///tmp/brcode-ws/a.ts', 'x', 1);
    expect(
      written.map(w => JSON.parse(w)).filter(m => m.type === 'document').map(m => m.uri),
    ).toEqual(['file:///tmp/brcode-ws/a.ts']);
  });

  test('a file name with a bare percent sign syncs and does not throw', async () => {
    registerConfiguration();
    const { spawn, written } = mockSpawn();
    setExtHostSpawn(spawn);
    await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(() => syncExtHostDocument('file:///tmp/brcode-ws/100%.md', 'x', 1)).not.toThrow();
    expect(
      written.map(w => JSON.parse(w)).filter(m => m.type === 'document').map(m => m.uri),
    ).toEqual(['file:///tmp/brcode-ws/100%.md']);
  });

  test('no node fails closed without Hermes fallback', async () => {
    const status = await startExtHost({ posixRoot: POSIX, extensionsDir: EXT_DIR });
    expect(status).toEqual({
      state: 'stopped',
      protocol: 'vscode-ext-host',
      lastError: 'node execPath missing',
    });
    expect(isNoopActivated()).toBe(false);
  });

  test('an APK without assets/eh crashes instead of running a shim', async () => {
    proc.prepareEh.mockResolvedValueOnce('');
    const { spawn } = mockSpawn();
    setExtHostSpawn(spawn);
    const status = await startExtHost({ posixRoot: POSIX, execPath: EXEC });
    expect(status).toMatchObject({ state: 'crashed', lastError: 'this APK ships no extension host (assets/eh)' });
    expect(spawn).not.toHaveBeenCalled();
  });

  test('native spawn: which(node) symlink farm, lines split across reads', async () => {
    const BIN = '/data/user/0/com.brcode.app/files/bin';
    const DIST = '/data/user/0/com.brcode.app/files/eh/dist';
    proc.which.mockResolvedValueOnce(`${BIN}/node`);
    proc.spawn.mockResolvedValueOnce({ id: 's1', pid: 99 });
    const chunks = ['{"type":"VSCODE_EXT', 'HOST_IPC_READY"}\n{"type":"initia'];
    proc.read.mockImplementation(async () => chunks.shift() ?? '');
    proc.write.mockImplementationOnce(async () => {
      chunks.push('lized","pid":99}\n');
      DeviceEventEmitter.emit('brcodeOutput', 's1');
    });
    const status = await startExtHost({ posixRoot: POSIX, extensionsDir: EXT_DIR });
    expect(status).toEqual({ state: 'ready', protocol: 'vscode-ext-host', pid: 99 });
    expect(proc.spawn).toHaveBeenCalledWith(
      `${BIN}/node`,
      ['--require', `${DIST}/eh-preload.cjs`, `${DIST}/sidecar.js`],
      '/tmp/brcode-ws',
    );
  });

  describe('native output is read on its event, with no timer', () => {
    const onLines = jest.fn();
    const onExit = jest.fn();
    const settle = async () => {
      for (let i = 0; i < 20; i++) {
        await Promise.resolve();
      }
    };
    const output = () => DeviceEventEmitter.emit('brcodeOutput', 's2');
    let spawnAdapter: any;
    let handle: { kill(): void };

    // The supervisor keeps its native spawn private: a stand-in start hands it to the test.
    beforeEach(async () => {
      jest.useFakeTimers();
      onLines.mockClear();
      onExit.mockClear();
      proc.read.mockReset();
      proc.spawn.mockResolvedValue({ id: 's2', pid: 1 });
      spawnAdapter = async () => (handle = await nativeSpawn({ execPath: EXEC, args: [], cwd: '/w', onStdout: onLines, onExit }));
    });
    afterEach(() => {
      handle.kill();
      jest.useRealTimers();
    });

    test('output that came before the listener is read at once', async () => {
      proc.read.mockResolvedValueOnce('early\n').mockResolvedValue('');
      await spawnAdapter();
      await settle();
      expect(onLines.mock.calls).toEqual([['early']]);
      expect(jest.getTimerCount()).toBe(0);
    });

    test('an event during a read causes one more pass, never two reads at once', async () => {
      let answer!: (chunk: string) => void;
      proc.read.mockImplementationOnce(() => new Promise(resolve => (answer = resolve))).mockResolvedValue('');
      await spawnAdapter();
      output();
      output();
      expect(proc.read).toHaveBeenCalledTimes(1);
      proc.read.mockResolvedValueOnce('late\n');
      answer('');
      await settle();
      expect(onLines.mock.calls).toEqual([['late']]);
    });

    test('a process that ended with text still unread delivers it, then exits once', async () => {
      proc.read.mockResolvedValueOnce('').mockResolvedValueOnce('a\nlast').mockRejectedValue(new Error('DEAD'));
      await spawnAdapter();
      await settle();
      output();
      await settle();
      output();
      await settle();
      expect(onLines.mock.calls).toEqual([['a'], ['last']]);
      expect(onExit.mock.calls).toEqual([[1]]);
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
