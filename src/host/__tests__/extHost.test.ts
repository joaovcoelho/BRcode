/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { bootServices, disposeServices } from '../../core';
import { registerExtHost } from '../../core/extHost';
import {
  getExtHostStatus,
  invokeMainThread,
  isNoopActivated,
  setExtHostSpawn,
  startExtHost,
  stopExtHost,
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
  },
}));

const proc = jest.requireMock('../../../specs/NativeBRCoreProc').default as {
  which: jest.Mock;
  spawn: jest.Mock;
  read: jest.Mock;
  write: jest.Mock;
};

const POSIX = 'file:///tmp/brcode-ws';
const EXEC = '/usr/bin/node';
const EXT_DIR = 'file:///tmp/brcode-ws/.brcode/ext';

function mockSpawn(opts?: { pid?: number }) {
  const pid = opts?.pid ?? 4242;
  let onExit: (code: number) => void = () => {};
  const spawn = jest.fn(
    (req: {
      onStdout: (line: string) => void;
      onExit: (code: number) => void;
    }) => {
      onExit = req.onExit;
      queueMicrotask(() =>
        req.onStdout(JSON.stringify({ type: 'VSCODE_EXTHOST_IPC_READY' })),
      );
      return {
        pid,
        write: () => {
          queueMicrotask(() =>
            req.onStdout(JSON.stringify({ type: 'initialized', pid })),
          );
        },
        kill: jest.fn(),
      };
    },
  );
  return {
    spawn,
    crash: (code = 1) => onExit(code),
  };
}

describe('G-EH', () => {
  beforeEach(() => {
    bootServices();
    registerExtHost();
  });

  afterEach(async () => {
    await stopExtHost();
    disposeServices();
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

  test('invokeMainThread MainThreadDebugService rejects NotImplemented', async () => {
    await expect(invokeMainThread('MainThreadDebugService')).rejects.toMatchObject({
      name: 'NotImplemented',
      code: 'NotImplemented',
    });
  });

  test('spawn exit moves state to crashed', async () => {
    const { spawn, crash } = mockSpawn({ pid: 7 });
    setExtHostSpawn(spawn);
    await expect(
      startExtHost({ posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR }),
    ).resolves.toMatchObject({ state: 'ready', protocol: 'vscode-ext-host', pid: 7 });
    crash(1);
    expect(getExtHostStatus()).toMatchObject({
      state: 'crashed',
      protocol: 'vscode-ext-host',
      lastError: 'exited (1)',
    });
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

  test('native spawn: which(node) symlink farm, bootstrap sibling, lines split across reads', async () => {
    const BIN = '/data/user/0/com.brcode.app/files/bin';
    proc.which.mockResolvedValueOnce(`${BIN}/node`);
    proc.spawn.mockResolvedValueOnce({ id: 's1', pid: 99 });
    const chunks = ['{"type":"VSCODE_EXT', 'HOST_IPC_READY"}\n{"type":"initia'];
    proc.read.mockImplementation(async () => chunks.shift() ?? '');
    proc.write.mockImplementationOnce(async () => {
      chunks.push('lized","pid":99}\n');
    });
    const status = await startExtHost({ posixRoot: POSIX, extensionsDir: EXT_DIR });
    expect(status).toEqual({ state: 'ready', protocol: 'vscode-ext-host', pid: 99 });
    expect(proc.spawn).toHaveBeenCalledWith(
      `${BIN}/node`,
      [`${BIN}/eh-bootstrap.js`, 'stable', EXT_DIR],
      '/tmp/brcode-ws',
    );
  });
});
