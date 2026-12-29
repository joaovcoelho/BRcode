/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {memoryPosix, registerFiles} from '../../core/files';
import {registerWorkspace} from '../../core/workspace';
import {closeFolder, openFolder} from '../workspace';
import {RUN_UNSUPPORTED, cmdlineForFile, lastRunError, registerRun, runActive, runFailureMessage, runKeepsSidebarOpen} from '../run';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = '/data/user/0/com.brcode.app/files';

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

jest.mock('../pty', () => ({
  spawn: jest.fn(async () => ({id: 's1', title: 'sh', cwd: `file://${POSIX}`})),
  write: jest.fn(async () => undefined),
}));

jest.mock('../mirror', () => ({
  syncFile: jest.fn(async () => ({})),
}));

jest.mock('../tasks', () => ({
  listTasks: jest.fn(async () => []),
  runTask: jest.fn(),
}));

function fakeSaf() {
  return {
    listChildren: async () => [],
    readFile: async () => '',
    writeFile: async () => {},
    createFile: async (_t: string, _d: string, name: string) => ({
      name,
      uri: name,
      isDirectory: false,
    }),
    deleteEntry: async () => {},
  };
}

describe('run active file', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerFiles({saf: fakeSaf(), posix: memoryPosix(POSIX)});
    await openFolder(GRANT);
    registerRun();
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('control characters and a leading dash never reach the TTY as typed', async () => {
    const pty = require('../pty') as {spawn: jest.Mock};
    expect(cmdlineForFile('a\x15rm -rf ~ #.js')).toBeUndefined();
    expect(cmdlineForFile('-x.py')).toBe('python3 ./-x.py');
    expect(cmdlineForFile('--eval=1.js')).toBe("node './--eval=1.js'");
    await expect(runActive(`file://${POSIX}/a\x15b.js`)).resolves.toBeUndefined();
    expect(lastRunError()).toMatch(/control characters/);
    expect(pty.spawn).not.toHaveBeenCalled();
  });

  test('maps extensions to interpreters', () => {
    expect(cmdlineForFile('a.py')).toBe('python3 a.py');
    expect(cmdlineForFile('A.PY')).toBe('python3 A.PY');
    expect(cmdlineForFile('a.js')).toBe('node a.js');
    expect(cmdlineForFile('src/index.ts')).toBe('node src/index.ts');
    expect(cmdlineForFile('a.sh')).toBe('/system/bin/sh a.sh');
    expect(cmdlineForFile("my dir/it's.mjs")).toBe("node 'my dir/it'\\''s.mjs'");
  });

  test('a nested ts file runs by its workspace-relative path', async () => {
    const pty = require('../pty') as {spawn: jest.Mock; write: jest.Mock};
    await runActive(`file://${POSIX}/src/index.ts`);
    expect(pty.write).toHaveBeenCalledWith('s1', 'node src/index.ts\n');
  });

  test('Run reconciles the file with SAF before spawning', async () => {
    const pty = require('../pty') as {spawn: jest.Mock};
    const mirror = require('../mirror') as {syncFile: jest.Mock};
    await runActive(`file://${POSIX}/src/index.ts`);
    expect(mirror.syncFile).toHaveBeenCalledWith('src/index.ts');
    expect(mirror.syncFile.mock.invocationCallOrder[0]).toBeLessThan(pty.spawn.mock.invocationCallOrder[0]);
  });

  test('a SAF uri maps to the same relative path', async () => {
    const pty = require('../pty') as {write: jest.Mock};
    await runActive(`${GRANT}/document/primary%3AProj%2Fsrc%2Findex.ts`);
    expect(pty.write).toHaveBeenCalledWith('s1', 'node src/index.ts\n');
  });

  test('main.py writes python3 into the workspace PTY', async () => {
    const pty = require('../pty') as {write: jest.Mock};
    await expect(runActive(`file://${POSIX}/main.py`)).resolves.toMatchObject({ptyId: 's1'});
    expect(pty.write).toHaveBeenCalledWith('s1', 'python3 main.py\n');
  });

  test('js file writes node into the workspace PTY', async () => {
    const pty = require('../pty') as {spawn: jest.Mock; write: jest.Mock};
    await expect(runActive(`file://${POSIX}/app.js`)).resolves.toMatchObject({ptyId: 's1'});
    expect(pty.spawn).toHaveBeenCalledWith({cwd: expect.stringContaining(POSIX)});
    expect(pty.write).toHaveBeenCalledWith('s1', expect.stringContaining('node app.js'));
  });

  test('unknown extension with no tasks sets lastRunError', async () => {
    await expect(runActive(`file://${POSIX}/note.md`)).resolves.toBeUndefined();
    expect(lastRunError()).toBe(RUN_UNSUPPORTED);
  });

  test('nothing runnable gives the toast "No runnable file"', async () => {
    await runActive(`file://${POSIX}/note.md`);
    expect(runFailureMessage()).toBe('No runnable file');
    await runActive();
    expect(runFailureMessage()).toBe('No runnable file');
  });

  test('other failures keep their own message', async () => {
    await runActive(`file://${POSIX}/bad\u0001.js`);
    expect(runFailureMessage()).toMatch(/control characters/);
  });

  test('run does not open the debug sidebar', () => {
    expect(runKeepsSidebarOpen()).toBe(false);
  });
});
