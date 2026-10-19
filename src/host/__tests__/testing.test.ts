/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerExtHost} from '../../core/extHost';
import {registerWorkspace} from '../../core/workspace';
import {setExtHostSpawn, startExtHost, stopExtHost} from '../extHost';
import {
  getTestOutcome,
  lastTestingError,
  listTests,
  registerTesting,
  runTest,
  toTestItemDTO,
} from '../testing';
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
const EXEC = '/usr/bin/node';
const SAMPLE = `${POSIX}/sample.test.js`;

function mockTestSpawn() {
  setExtHostSpawn(req => {
    queueMicrotask(() => req.onStdout(JSON.stringify({type: 'VSCODE_EXTHOST_IPC_READY'})));
    return {
      pid: 12,
      write: (data: string) => {
        const line = data.trim().split('\n').pop() ?? '';
        let msg: {type?: string; id?: number; name?: string; args?: {id?: unknown}};
        try {
          msg = JSON.parse(line) as typeof msg;
        } catch {
          return;
        }
        if (msg.type === 'rpc' && msg.name === 'listTests') {
          queueMicrotask(() =>
            req.onStdout(
              JSON.stringify({
                type: 'rpcResult',
                id: msg.id,
                result: [
                  {
                    id: 'fixture/one',
                    label: 'adds one',
                    uri: SAMPLE,
                    range: {start: {line: 3}},
                  },
                ],
              }),
            ),
          );
          return;
        }
        if (msg.type === 'rpc' && msg.name === 'runTest') {
          const testId =
            msg.args && typeof msg.args === 'object' && typeof msg.args.id === 'string'
              ? msg.args.id
              : '';
          queueMicrotask(() =>
            req.onStdout(
              JSON.stringify({
                type: 'rpcResult',
                id: msg.id,
                result: testId === 'fixture/bad' ? 'fail' : 'pass',
              }),
            ),
          );
          return;
        }
        queueMicrotask(() => req.onStdout(JSON.stringify({type: 'initialized', pid: 12})));
      },
      kill: jest.fn(),
    };
  });
}

describe('G-TEST', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerExtHost();
    registerTesting();
    await openFolder(GRANT);
  });

  afterEach(async () => {
    await stopExtHost();
    await closeFolder();
    disposeServices();
  });

  test('maps one ITestItem onto TestItemDTO fields only', () => {
    expect(
      toTestItemDTO({
        id: 'fixture/one',
        label: 'adds one',
        uri: SAMPLE,
        range: {start: {line: 3}},
        state: 'queued',
      }),
    ).toEqual({
      id: 'fixture/one',
      label: 'adds one',
      uri: SAMPLE,
      range: {line: 4},
    });
  });

  test('listTests and runTest round-trip a fixture pass', async () => {
    mockTestSpawn();
    await startExtHost({posixRoot: POSIX, execPath: EXEC});
    await expect(listTests()).resolves.toEqual([
      {id: 'fixture/one', label: 'adds one', uri: SAMPLE, range: {line: 4}},
    ]);
    await expect(runTest('fixture/one')).resolves.toBe('pass');
    expect(getTestOutcome('fixture/one')).toBe('pass');
  });

  test('runTest reports fail for fixture/bad', async () => {
    mockTestSpawn();
    await startExtHost({posixRoot: POSIX, execPath: EXEC});
    await expect(runTest('fixture/bad')).resolves.toBe('fail');
    expect(getTestOutcome('fixture/bad')).toBe('fail');
  });

  test('crashed or not-ready EH lists none with an error', async () => {
    await expect(listTests()).resolves.toEqual([]);
    expect(lastTestingError()).toBe('extension host not ready');
  });
});
