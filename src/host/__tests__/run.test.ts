/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {memoryPosix, registerFiles} from '../../core/files';
import {registerWorkspace} from '../../core/workspace';
import {closeFolder, openFolder} from '../workspace';
import {cmdlineForFile, lastRunError, runActive, runKeepsSidebarOpen} from '../run';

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
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('maps extensions to interpreters', () => {
    expect(cmdlineForFile('a.py')).toBe('python3 a.py || python a.py');
    expect(cmdlineForFile('a.js')).toBe('node a.js');
    expect(cmdlineForFile('a.sh')).toBe('/system/bin/sh a.sh');
  });

  test('js file writes node into the workspace PTY', async () => {
    const pty = require('../pty') as {spawn: jest.Mock; write: jest.Mock};
    await expect(runActive(`file://${POSIX}/app.js`)).resolves.toMatchObject({id: 's1'});
    expect(pty.spawn).toHaveBeenCalledWith({cwd: expect.stringContaining(POSIX)});
    expect(pty.write).toHaveBeenCalledWith('s1', expect.stringContaining('node app.js'));
  });

  test('unknown extension with no tasks sets lastRunError', async () => {
    await expect(runActive(`file://${POSIX}/note.md`)).resolves.toBeUndefined();
    expect(lastRunError()).toBe('nothing to run');
  });

  test('run does not open the debug sidebar', () => {
    expect(runKeepsSidebarOpen()).toBe(false);
  });
});
