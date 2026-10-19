/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerExtHost} from '../../core/extHost';
import {registerWorkspace} from '../../core/workspace';
import {encodeHostMessage} from '../../ui/monaco/protocol';
import {
  getBreakpoints,
  getStopped,
  launch,
  registerDebug,
  toggleBreakpoint,
} from '../debug';
import {setExtHostSpawn, startExtHost, stopExtHost} from '../extHost';
import {closeFolder, openFolder} from '../workspace';

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

jest.mock('../../../specs/NativeBRCoreProc', () => ({
  __esModule: true,
  default: {
    which: jest.fn(async () => {
      throw new Error('not found');
    }),
    execFile: jest.fn(),
    prepareEh: jest.fn(async () => '/data/user/0/com.brcode.app/files/eh/dist'),
  },
}));

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = 'file:///data/user/0/com.brcode.app/files';
const PROGRAM = `${POSIX}/fixture.js`;
const EXEC = '/usr/bin/node';

function mockDebugSpawn() {
  setExtHostSpawn(req => {
    queueMicrotask(() =>
      req.onStdout(JSON.stringify({type: 'VSCODE_EXTHOST_IPC_READY'})),
    );
    return {
      pid: 11,
      write: (data: string) => {
        const line = data.trim().split('\n').pop() ?? '';
        let msg: {type?: string; id?: number; name?: string; args?: {program?: string; line?: number}};
        try {
          msg = JSON.parse(line) as typeof msg;
        } catch {
          return;
        }
        if (msg.type === 'rpc' && msg.name === 'debugLaunch') {
          const dto = msg.args ?? {};
          queueMicrotask(() => {
            if (!dto.program) {
              req.onStdout(
                JSON.stringify({
                  type: 'rpcError',
                  id: msg.id,
                  error: {name: 'Error', code: 'Error', message: 'program missing'},
                }),
              );
              return;
            }
            req.onStdout(
              JSON.stringify({
                type: 'rpcResult',
                id: msg.id,
                result: {
                  threadId: 1,
                  reason: 'breakpoint',
                  line: dto.line ?? 4,
                  column: 1,
                  uri: dto.program,
                },
              }),
            );
          });
          return;
        }
        queueMicrotask(() =>
          req.onStdout(JSON.stringify({type: 'initialized', pid: 11})),
        );
      },
      kill: jest.fn(),
    };
  });
}

describe('G-DEBUG', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerExtHost();
    registerDebug();
    await openFolder(GRANT);
  });

  afterEach(async () => {
    await stopExtHost();
    await closeFolder();
    disposeServices();
  });

  test('toggleBreakpoint round-trips C-EDITOR breakpoints lines', () => {
    expect(toggleBreakpoint(PROGRAM, 4)).toEqual([4]);
    expect(toggleBreakpoint(PROGRAM, 9)).toEqual([4, 9]);
    expect(getBreakpoints(PROGRAM)).toEqual([4, 9]);
    expect(JSON.parse(encodeHostMessage({type: 'breakpoints', lines: getBreakpoints(PROGRAM)}))).toEqual(
      {type: 'breakpoints', lines: [4, 9]},
    );
    expect(toggleBreakpoint(PROGRAM, 4)).toEqual([9]);
  });

  test('launch hits fixture stop at breakpoint line', async () => {
    mockDebugSpawn();
    await expect(
      startExtHost({posixRoot: POSIX, execPath: EXEC}),
    ).resolves.toMatchObject({state: 'ready'});
    toggleBreakpoint(PROGRAM, 4);
    await expect(
      launch({type: 'fixture', request: 'launch', program: PROGRAM, cwd: POSIX}),
    ).resolves.toEqual({
      threadId: 1,
      reason: 'breakpoint',
      line: 4,
      column: 1,
      uri: PROGRAM,
    });
    expect(getStopped()?.line).toBe(4);
  });

  test('failed launch does not emit DebugStoppedDTO', async () => {
    mockDebugSpawn();
    await startExtHost({posixRoot: POSIX, execPath: EXEC});
    await expect(
      launch({type: 'fixture', request: 'launch', cwd: POSIX}),
    ).resolves.toBeUndefined();
    expect(getStopped()).toBeUndefined();
    await expect(
      launch({
        type: 'fixture',
        request: 'launch',
        program: 'file:///etc/passwd',
        cwd: POSIX,
      }),
    ).resolves.toBeUndefined();
    expect(getStopped()).toBeUndefined();
  });
});
