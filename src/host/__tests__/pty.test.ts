/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerWorkspace} from '../../core/workspace';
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

jest.mock('../../../specs/NativeBRCorePty', () => ({
  __esModule: true,
  default: {
    spawn: jest.fn(),
    write: jest.fn(),
    resize: jest.fn(),
    kill: jest.fn(),
    read: jest.fn(),
    waitFor: jest.fn(),
  },
}));

const FILES = '/data/user/0/com.brcode.app/files';
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    appDirs: jest.fn(() => ({
      appRoot: '/data/user/0/com.brcode.app/files',
      tmpDir: '/data/user/0/com.brcode.app/cache',
      userDataPath: '/data/user/0/com.brcode.app/files/user',
      extensionsPath: '/data/user/0/com.brcode.app/files/extensions',
      nativeLibDir: '/data/app/x/lib/arm64',
    })),
  },
}));

jest.mock('../configuration', () => ({getConfiguration: jest.fn()}));
jest.mock('../extHost', () => ({getExtHostStatus: jest.fn(() => ({state: 'stopped'})), invokeMainThread: jest.fn()}));

import {getConfiguration} from '../configuration';
import {getExtHostStatus, invokeMainThread} from '../extHost';
import NativeBRCorePty from '../../../specs/NativeBRCorePty';
import {kill, read, spawn, write} from '../pty';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = 'file:///data/user/0/com.brcode.app/files';

const pty = NativeBRCorePty as unknown as {
  spawn: jest.Mock;
  write: jest.Mock;
  resize: jest.Mock;
  kill: jest.Mock;
  read: jest.Mock;
  waitFor: jest.Mock;
};

const invoke = invokeMainThread as jest.Mock;
const status = getExtHostStatus as jest.Mock;

const BASH = `${FILES}/bin/bash`;
// args, unsetEnv, strictShell when the caller sets none.
const DEFAULTS = [[], [], false] as const;

const ENV = {
  PATH: `${FILES}/bin:${FILES}/home/.local/bin:${FILES}/alpine/usr/bin:${FILES}/alpine/usr/sbin:${FILES}/alpine/bin:${FILES}/alpine/sbin:/system/bin`,
  HOME: `${FILES}/home`,
  TMPDIR: '/data/user/0/com.brcode.app/cache',
  LD_LIBRARY_PATH: '/data/app/x/lib/arm64',
  ENV: `${FILES}/etc/mkshrc`,
  BRCODE_RC: `${FILES}/etc/bashrc`,
  TERM: 'xterm-256color',
  // An entry with a cursor-up capability, so readline wraps long input lines instead of scrolling them.
  TERMCAP: expect.stringMatching(/^xterm-256color\|.*:up=\\E\[A:/),
  COLORTERM: 'truecolor',
  PYTHONHOME: `${FILES}/python`,
  SSL_CERT_FILE: `${FILES}/etc/cacert.pem`,
  // The prompt shows the folder name, not the workspace's hash directory.
  BRCODE_WORKSPACE: FILES,
  BRCODE_PROMPT_NAME: 'Proj',
};

describe('G-PTY', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    invoke.mockReset();
    status.mockReset().mockReturnValue({state: 'stopped'});
    pty.spawn.mockReset().mockResolvedValue({id: 'sess-1', pid: 4242});
    pty.write.mockReset().mockResolvedValue(undefined);
    pty.resize.mockReset().mockResolvedValue(undefined);
    pty.kill.mockReset().mockResolvedValue(undefined);
    pty.read.mockReset().mockResolvedValue('hi');
    pty.waitFor.mockReset().mockReturnValue(new Promise(() => {}));
    await openFolder(GRANT);
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('spawn uses posixRoot and echo hi returns data', async () => {
    const session = await spawn();
    expect(session).toEqual({id: 'sess-1', title: 'bash', cwd: POSIX, pid: 4242});
    expect(session.pid).toBeGreaterThan(0);
    expect(pty.spawn).toHaveBeenCalledWith(POSIX, 80, 24, ENV, BASH, ...DEFAULTS);
    await write(session.id, 'echo hi\n');
    expect(pty.write).toHaveBeenCalledWith('sess-1', 'echo hi\n');
    await expect(read(session.id)).resolves.toEqual({type: 'data', bytes: 'hi'});
    await expect(kill(session.id)).resolves.toEqual({type: 'exit', code: 0});
  });

  test('args, unsetEnv and strictShell reach the native spawn', async () => {
    await spawn({args: ['-c', 'echo hi'], unsetEnv: ['FOO'], strictShell: true});
    expect(pty.spawn).toHaveBeenCalledWith(POSIX, 80, 24, ENV, BASH, ['-c', 'echo hi'], ['FOO'], true);
  });

  test('a rejected spawn (strict shell missing) reaches the caller', async () => {
    pty.spawn.mockRejectedValue(new Error('shell not found: /nope'));
    await expect(spawn({shell: '/nope', strictShell: true})).rejects.toThrow('shell not found');
  });

  test('the promptName setting renames the prompt; blank keeps the folder name', async () => {
    (getConfiguration as jest.Mock).mockReturnValueOnce(' my-app ').mockReturnValueOnce('  ');
    await spawn();
    await spawn();
    expect(pty.spawn.mock.calls[0][3].BRCODE_PROMPT_NAME).toBe('my-app');
    expect(pty.spawn.mock.calls[1][3].BRCODE_PROMPT_NAME).toBe('Proj');
  });

  test('env is forwarded on spawn over the shell env', async () => {
    await spawn({env: {FOO: 'bar'}});
    expect(pty.spawn).toHaveBeenCalledWith(POSIX, 80, 24, {...ENV, FOO: 'bar'}, BASH, ...DEFAULTS);
  });

  test('spawn passes the env returned by the extension host', async () => {
    status.mockReturnValue({state: 'ready'});
    invoke.mockResolvedValue({...ENV, FOO: 'ext'});
    await spawn();
    expect(invoke).toHaveBeenCalledWith('terminalEnv', ENV);
    expect(pty.spawn).toHaveBeenCalledWith(POSIX, 80, 24, {...ENV, FOO: 'ext'}, BASH, ...DEFAULTS);
  });

  test('spawn keeps the base env when the extension host rejects or answers nothing', async () => {
    status.mockReturnValue({state: 'ready'});
    invoke.mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(undefined);
    await spawn();
    await spawn();
    expect(pty.spawn).toHaveBeenNthCalledWith(1, POSIX, 80, 24, ENV, BASH, ...DEFAULTS);
    expect(pty.spawn).toHaveBeenNthCalledWith(2, POSIX, 80, 24, ENV, BASH, ...DEFAULTS);
  });

  test('spawn does not ask a stopped extension host', async () => {
    await spawn();
    expect(invoke).not.toHaveBeenCalled();
  });

  test('spawn defaults to the bundled bash and passes BRCODE_RC', async () => {
    const session = await spawn();
    expect(session.title).toBe('bash');
    const call = pty.spawn.mock.calls[0];
    expect(call[4]).toBe(`${FILES}/bin/bash`);
    expect(call[3].BRCODE_RC).toBe(`${FILES}/etc/bashrc`);
  });

  test('shell env: PATH starts with filesDir/bin; HOME, TMPDIR, LD_LIBRARY_PATH, ENV set', async () => {
    await spawn();
    const env = pty.spawn.mock.calls[0][3];
    expect(env.PATH.startsWith(`${FILES}/bin:`)).toBe(true);
    expect(env.HOME).toBe(`${FILES}/home`);
    expect(env.TMPDIR).toBeTruthy();
    expect(env.LD_LIBRARY_PATH).toBe('/data/app/x/lib/arm64');
    expect(env.ENV).toBe(`${FILES}/etc/mkshrc`);
  });

  test('exit is reported with its code after output drains', async () => {
    pty.waitFor.mockResolvedValue(3);
    pty.read.mockResolvedValueOnce('bye\n').mockResolvedValue('');
    const session = await spawn();
    await Promise.resolve();
    await expect(read(session.id)).resolves.toEqual({type: 'data', bytes: 'bye\n'});
    await expect(read(session.id)).resolves.toEqual({type: 'exit', code: 3});
    // Kept for replay until the tab is closed.
    expect(pty.kill).not.toHaveBeenCalled();
  });

  test('anyCwdUnderFiles passes a cwd outside the workspace to the native check', async () => {
    pty.spawn.mockResolvedValue({id: 's', pid: 1});
    pty.waitFor.mockReturnValue(new Promise(() => {}));
    await spawn({cwd: '/data/user/0/com.brcode.app/other', anyCwdUnderFiles: true});
    expect(pty.spawn.mock.calls[0][0]).toBe('/data/user/0/com.brcode.app/other');
  });

  test('FOREIGN cwd is rejected', async () => {
    await expect(spawn({cwd: 'file:///etc'})).rejects.toMatchObject({code: 'FOREIGN'});
    expect(pty.spawn).not.toHaveBeenCalled();
  });
});
