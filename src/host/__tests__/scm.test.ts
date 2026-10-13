/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerCommands} from '../../core/commands';
import {registerWorkspace} from '../../core/workspace';
import {closeFolder, openFolder} from '../workspace';
import {executeCommand} from '../commands';
import {getScmState, initScm, refreshScm, registerScm} from '../scm';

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
    which: jest.fn(),
    execFile: jest.fn(),
  },
}));

import NativeBRCoreProc from '../../../specs/NativeBRCoreProc';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const FOO = 'file:///data/user/0/com.brcode.app/files/foo.ts';

const proc = NativeBRCoreProc as unknown as {
  which: jest.Mock;
  execFile: jest.Mock;
};

describe('G-SCM', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerCommands();
    registerScm();
    proc.which.mockReset().mockResolvedValue('/usr/bin/git');
    proc.execFile.mockReset();
    await openFolder(GRANT);
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('porcelain maps one modified file', async () => {
    proc.execFile.mockResolvedValue({
      stdout: `## main\n M foo.ts\n`,
      stderr: '',
      exitCode: 0,
    });
    await expect(refreshScm()).resolves.toEqual({
      branch: 'main',
      ahead: 0,
      behind: 0,
      changes: [{uri: FOO, status: 'M'}],
    });
    expect(proc.execFile).toHaveBeenCalledWith(
      '/usr/bin/git',
      ['status', '--porcelain=v1', '-b'],
      '/data/user/0/com.brcode.app/files',
    );
    expect(getScmState().changes[0]?.uri).toBe(FOO);
  });

  test('git init then branch is non-null', async () => {
    proc.execFile.mockImplementation(async (_file: string, args: readonly string[]) => {
      if (args[0] === 'init') {
        return {stdout: '', stderr: '', exitCode: 0};
      }
      return {stdout: '## main\n', stderr: '', exitCode: 0};
    });
    await expect(initScm()).resolves.toMatchObject({branch: 'main', changes: []});
    expect(proc.execFile).toHaveBeenCalledWith(
      '/usr/bin/git',
      ['init'],
      '/data/user/0/com.brcode.app/files',
    );
    await expect(executeCommand('git.init')).resolves.toMatchObject({branch: 'main'});
  });

  test('missing git sets error and empty changes', async () => {
    proc.which.mockRejectedValue(new Error('not found'));
    await expect(refreshScm()).resolves.toEqual({
      branch: null,
      ahead: 0,
      behind: 0,
      changes: [],
      error: 'git missing',
    });
    expect(proc.execFile).not.toHaveBeenCalled();
  });
});
