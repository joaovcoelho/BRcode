/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {memoryPosix, registerFiles} from '../../core/files';
import {registerWorkspace} from '../../core/workspace';
import {closeFolder, openFolder} from '../workspace';
import {lastTaskError, listTasks, registerTasks, runTask} from '../tasks';
import {kill, list} from '../terminals';

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    appDirs: jest.fn(() => ({
      appRoot: '/files',
      tmpDir: '/cache',
      userDataPath: '/files/user',
      extensionsPath: '/files/extensions',
      nativeLibDir: '/lib',
    })),
  },
}));

jest.mock('../../../specs/NativeBRCorePty', () => ({
  __esModule: true,
  default: {
    spawn: jest.fn(),
    write: jest.fn(),
    resize: jest.fn(),
    kill: jest.fn(),
    read: jest.fn(),
    waitFor: jest.fn(() => new Promise(() => {})),
  },
}));

import NativeBRCorePty from '../../../specs/NativeBRCorePty';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = '/data/user/0/com.brcode.app/files';
const TASKS = `${POSIX}/.vscode/tasks.json`;

const pty = NativeBRCorePty as unknown as {
  spawn: jest.Mock;
  write: jest.Mock;
};

function fakeSaf() {
  return {
    listChildren: async () => [],
    readFile: async () => {
      throw new Error('missing');
    },
    writeFile: async () => {},
    createFile: async () => ({name: 'x', uri: '', isDirectory: false}),
    deleteEntry: async () => {},
  };
}

describe('G-TASK', () => {
  let posix: ReturnType<typeof memoryPosix>;

  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    posix = memoryPosix(POSIX);
    registerFiles({saf: fakeSaf(), posix});
    registerTasks();
    pty.spawn.mockReset().mockResolvedValue({id: 'sess-task', pid: 1});
    pty.write.mockReset().mockResolvedValue(undefined);
    await openFolder(GRANT);
  });

  afterEach(async () => {
    // Stops the read pumps.
    await Promise.all(list().map(entry => kill(entry.id)));
    await closeFolder();
    disposeServices();
  });

  test('parses tasks.json echo into TaskDTO', async () => {
    await posix.mkdir(`${POSIX}/.vscode`);
    await posix.write(
      TASKS,
      JSON.stringify({
        version: '2.0.0',
        tasks: [{label: 'echo', type: 'shell', command: 'echo', args: ['hi']}],
      }),
    );
    await expect(listTasks()).resolves.toEqual([
      {id: 'workspace:echo', label: 'echo', type: 'shell', source: 'workspace'},
    ]);
    expect(lastTaskError()).toBeUndefined();
  });

  test('missing tasks.json lists none', async () => {
    await expect(listTasks()).resolves.toEqual([]);
    expect(lastTaskError()).toBeUndefined();
  });

  test('malformed tasks.json is a readable error and does not spawn', async () => {
    await posix.mkdir(`${POSIX}/.vscode`);
    await posix.write(TASKS, '{not json');
    await expect(listTasks()).resolves.toEqual([]);
    expect(lastTaskError()).toBe('malformed tasks.json');
    await expect(runTask('workspace:echo')).resolves.toBeUndefined();
    expect(pty.spawn).not.toHaveBeenCalled();
  });

  test('runTask spawns C-TERM and writes echo hi', async () => {
    await posix.mkdir(`${POSIX}/.vscode`);
    await posix.write(
      TASKS,
      JSON.stringify({
        version: '2.0.0',
        tasks: [{label: 'echo', type: 'shell', command: 'echo', args: ['hi']}],
      }),
    );
    await expect(runTask('workspace:echo')).resolves.toMatchObject({
      id: expect.any(Number),
      ptyId: 'sess-task',
      name: 'echo',
      cwd: `file://${POSIX}`,
      pid: 1,
    });
    expect(pty.spawn).toHaveBeenCalledWith(
      `file://${POSIX}`,
      80,
      24,
      expect.objectContaining({PATH: '/files/bin:/files/home/.local/bin:/files/alpine/usr/bin:/files/alpine/usr/sbin:/files/alpine/bin:/files/alpine/sbin:/system/bin'}),
      '/files/bin/bash',
      [],
      [],
      false,
    );
    expect(pty.write).toHaveBeenCalledWith('sess-task', 'echo hi\n');
  });
});
