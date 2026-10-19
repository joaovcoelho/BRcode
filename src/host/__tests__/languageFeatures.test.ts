/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerExtHost} from '../../core/extHost';
import {registerMarkers} from '../../core/markers';
import {registerWorkspace} from '../../core/workspace';
import {
  invokeMainThread,
  setExtHostSpawn,
  startExtHost,
  stopExtHost,
  wireExtHostSidecar,
} from '../extHost';
import {
  completeItems,
  definitionAt,
  formatText,
  hoverAt,
  registerLanguageFeatures,
} from '../languageFeatures';
import {listMarkers} from '../markers';
import {getOutput, registerOutput} from '../output';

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

const POSIX = 'file:///tmp/brcode-ws';
const EXEC = '/usr/bin/node';
const EXT_DIR = 'file:///tmp/brcode-ws/.brcode/ext';

const FIXTURE_MARKER = {
  severity: 'error' as const,
  line: 3,
  column: 1,
  endLine: 3,
  endColumn: 8,
  message: 'unexpected token',
  source: 'fixture',
};

const RPC_RESULT: Record<string, unknown> = {
  provideCompletionItems: [{label: 'hello', insertText: 'hello'}, {label: 'fn', insertText: 'fn($1)', snippet: true}],
  provideHover: '**hello** from fixture',
  provideDefinition: {line: 1},
  provideDocumentFormattingEdits: 'formatted\n',
};

function mockRpcSpawn() {
  setExtHostSpawn(req => {
    queueMicrotask(() =>
      req.onStdout(JSON.stringify({type: 'VSCODE_EXTHOST_IPC_READY'})),
    );
    return {
      pid: 9,
      write: (data: string) => {
        const line = data.trim().split('\n').pop() ?? '';
        let msg: {type?: string; id?: number; name?: string};
        try {
          msg = JSON.parse(line) as {type?: string; id?: number; name?: string};
        } catch {
          return;
        }
        if (msg.type === 'rpc') {
          queueMicrotask(() =>
            req.onStdout(
              JSON.stringify({
                type: 'rpcResult',
                id: msg.id,
                result: RPC_RESULT[msg.name ?? ''],
              }),
            ),
          );
          return;
        }
        queueMicrotask(() => {
          req.onStdout(
            JSON.stringify({
              type: 'diagnostics',
              uri: 'file:///tmp/a.fixture',
              items: [FIXTURE_MARKER],
            }),
          );
          req.onStdout(
            JSON.stringify({
              type: 'output',
              name: 'fixture',
              text: 'hello from fixture\n',
            }),
          );
          req.onStdout(JSON.stringify({type: 'initialized', pid: 9}));
        });
      },
      kill: jest.fn(),
    };
  });
}

describe('language features sidecar RPC', () => {
  beforeEach(() => {
    bootServices();
    registerWorkspace();
    registerExtHost();
    registerLanguageFeatures();
    registerMarkers();
    registerOutput();
    wireExtHostSidecar();
  });

  afterEach(async () => {
    await stopExtHost();
    disposeServices();
  });

  test('EH not ready fail-closes to empty completions and no hover', async () => {
    await expect(completeItems({line: 1, column: 1})).resolves.toEqual([]);
    await expect(hoverAt({line: 1, column: 1})).resolves.toBe('');
    await expect(definitionAt({line: 1, column: 1})).resolves.toBeUndefined();
    await expect(formatText()).resolves.toBeUndefined();
    await expect(invokeMainThread('MainThreadDebugService')).rejects.toMatchObject({
      name: 'NotImplemented',
      code: 'NotImplemented',
    });
  });

  test('ready EH maps sidecar completion hover definition format', async () => {
    mockRpcSpawn();
    await expect(
      startExtHost({posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR}),
    ).resolves.toMatchObject({state: 'ready'});

    await expect(completeItems({line: 1, column: 3})).resolves.toEqual([
      {label: 'hello', insertText: 'hello'},
      {label: 'fn', insertText: 'fn($1)', snippet: true},
    ]);
    await expect(hoverAt({line: 1, column: 1})).resolves.toBe('**hello** from fixture');
    await expect(definitionAt({line: 1, column: 1})).resolves.toEqual({line: 1});
    await expect(formatText()).resolves.toBe('formatted\n');
    await expect(invokeMainThread('MainThreadDebugService')).rejects.toMatchObject({
      name: 'NotImplemented',
      code: 'NotImplemented',
    });
  });

  test('sidecar diagnostics and output land on Host services', async () => {
    mockRpcSpawn();
    await expect(
      startExtHost({posixRoot: POSIX, execPath: EXEC, extensionsDir: EXT_DIR}),
    ).resolves.toMatchObject({state: 'ready'});
    expect(listMarkers()).toEqual([FIXTURE_MARKER]);
    expect(getOutput()).toEqual({name: 'fixture', text: 'hello from fixture\n'});
  });
});
