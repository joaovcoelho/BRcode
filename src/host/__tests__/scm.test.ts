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
import {
  commit,
  diff,
  discard,
  getScmState,
  initScm,
  log,
  refreshScm,
  registerScm,
  setIdentity,
  stage,
  unstage,
} from '../scm';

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

jest.mock('../mirror', () => ({
  syncPosix: jest.fn(async () => ({errors: [], conflicts: []})),
}));

jest.mock('../files', () => ({
  read: jest.fn(async () => ({text: 'new\n'})),
}));

import NativeBRCoreFS from '../../../specs/NativeBRCoreFS';
import NativeBRCoreProc from '../../../specs/NativeBRCoreProc';
import {syncPosix} from '../mirror';

// Node in Jest only (no @types/node in the RN tsconfig), as in configuration.test.ts.
const {spawnSync} = require('child_process') as {
  spawnSync(
    file: string,
    args: string[],
    opts?: {cwd?: string; encoding?: string; env?: Record<string, string | undefined>},
  ): {stdout: string; stderr: string; status: number | null};
};
const {mkdtempSync, rmSync, writeFileSync} = require('fs') as {
  mkdtempSync(prefix: string): string;
  rmSync(dir: string, opts: {recursive: boolean; force: boolean}): void;
  writeFileSync(file: string, text: string): void;
};
const {tmpdir} = require('os') as {tmpdir(): string};
const {join} = require('path') as {join(...parts: string[]): string};
const env = (require('process') as {env: Record<string, string | undefined>}).env;

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const ROOT = '/data/user/0/com.brcode.app/files';
const FOO = `file://${ROOT}/foo.ts`;

const proc = NativeBRCoreProc as unknown as {which: jest.Mock; execFile: jest.Mock};
const fsMock = NativeBRCoreFS as unknown as {workspacePosixRoot: jest.Mock};
const ok = (stdout = '') => ({stdout, stderr: '', exitCode: 0});
const fail = (stderr: string) => ({stdout: '', stderr, exitCode: 128});
/** The git subcommand of an execFile call, after the `-c key=value` hardening prefix. */
const sub = (args: readonly string[]) => {
  let i = 0;
  while (args[i] === '-c') {
    i += 2;
  }
  return args[i];
};
/** The one-time repo config vetting call is not an SCM operation. */
const isVet = (args: readonly string[]) => args.includes('--no-includes');
const gitCalls = () => proc.execFile.mock.calls.filter(c => !isVet(c[1])).map(c => sub(c[1]));
const SAFE = ['-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null'];
const gitArgs = (): string[][] =>
  proc.execFile.mock.calls.filter(c => !isVet(c[1])).map(c => c[1].slice(SAFE.length));

async function setup(root = ROOT) {
  await closeFolder();
  disposeServices();
  bootServices();
  registerWorkspace();
  registerCommands();
  registerScm();
  fsMock.workspacePosixRoot.mockReturnValue(root);
  await openFolder(GRANT);
}

describe('G-SCM', () => {
  beforeEach(async () => {
    proc.which.mockReset().mockResolvedValue('/usr/bin/git');
    proc.execFile.mockReset();
    (syncPosix as jest.Mock).mockClear();
    await setup();
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('porcelain v2 maps branch, ahead/behind, staged and unstaged entries', async () => {
    proc.execFile.mockResolvedValue(
      ok(
        [
          '# branch.oid 1234567890abcdef',
          '# branch.head main',
          '# branch.upstream origin/main',
          '# branch.ab +2 -1',
          '1 MM N... 100644 100644 100644 aaa bbb foo.ts',
          '1 A. N... 000000 100644 100644 000 ccc dir/new file.ts',
          '1 .D N... 100644 100644 000000 ddd ddd gone.ts',
          '2 R. N... 100644 100644 100644 eee eee R100 renamed.ts\told.ts',
          'u UU N... 100644 100644 100644 100644 f1 f2 f3 conflict.ts',
          '? untracked.txt',
          '',
        ].join('\n'),
      ),
    );
    await expect(refreshScm()).resolves.toEqual({
      branch: 'main',
      ahead: 2,
      behind: 1,
      changes: [
        {uri: FOO, path: 'foo.ts', status: 'M', staged: true},
        {uri: FOO, path: 'foo.ts', status: 'M', staged: false},
        {uri: `file://${ROOT}/dir/new file.ts`, path: 'dir/new file.ts', status: 'A', staged: true},
        {uri: `file://${ROOT}/gone.ts`, path: 'gone.ts', status: 'D', staged: false},
        {uri: `file://${ROOT}/renamed.ts`, path: 'renamed.ts', origPath: 'old.ts', status: 'R', staged: true},
        {uri: `file://${ROOT}/conflict.ts`, path: 'conflict.ts', status: 'U', staged: false},
        {uri: `file://${ROOT}/untracked.txt`, path: 'untracked.txt', status: '?', staged: false},
      ],
    });
    expect(proc.execFile).toHaveBeenCalledWith(
      '/usr/bin/git',
      [...SAFE, 'status', '--porcelain=v2', '--branch'],
      ROOT,
      0,
    );
    expect(getScmState().ahead).toBe(2);
  });

  test('a detached HEAD has no branch', async () => {
    proc.execFile.mockResolvedValue(ok('# branch.oid abc\n# branch.head (detached)\n'));
    await expect(refreshScm()).resolves.toMatchObject({branch: null, changes: []});
  });

  test('"not a git repository" maps to NO_REPO, and Initialize runs git init', async () => {
    proc.execFile.mockResolvedValue(
      fail('fatal: not a git repository (or any of the parent directories): .git'),
    );
    await expect(refreshScm()).resolves.toMatchObject({code: 'NO_REPO', branch: null});
    proc.execFile.mockReset().mockImplementation(async (_f: string, args: readonly string[]) =>
      sub(args) === 'init' ? ok() : ok('# branch.oid (initial)\n# branch.head main\n'),
    );
    await expect(executeCommand('git.init')).resolves.toEqual({
      branch: 'main',
      ahead: 0,
      behind: 0,
      changes: [],
    });
    expect(gitCalls()).toEqual(['init', 'status']);
    expect(syncPosix).toHaveBeenCalledTimes(1);
    await expect(initScm()).resolves.toMatchObject({branch: 'main'});
  });

  test('commit("") is rejected before git runs', async () => {
    await expect(commit('')).rejects.toThrow('empty');
    await expect(commit('   ')).rejects.toThrow('empty');
    expect(proc.execFile).not.toHaveBeenCalled();
  });

  test('a missing identity gives NEEDS_IDENTITY and never runs commit', async () => {
    proc.execFile.mockResolvedValue({stdout: '', stderr: '', exitCode: 1});
    await expect(commit('docs')).rejects.toMatchObject({code: 'NEEDS_IDENTITY'});
    proc.execFile.mockResolvedValue(ok('user.name smoke\n'));
    await expect(commit('docs')).rejects.toMatchObject({code: 'NEEDS_IDENTITY'});
    expect(gitCalls()).toEqual(['config', 'config']);
  });

  test('commit runs git commit, then syncs the mirror and refreshes', async () => {
    proc.execFile.mockImplementation(async (_f: string, args: readonly string[]) =>
      sub(args) === 'config' ? ok('user.name a\nuser.email a@b.c\n') : ok('# branch.head main\n'),
    );
    await commit('docs');
    expect(gitArgs()[1]).toEqual(['commit', '-q', '-m', 'docs']);
    expect(syncPosix).toHaveBeenCalledTimes(1);
    expect(gitCalls()).toEqual(['config', 'commit', 'status']);
  });

  test('an untracked file or an unborn HEAD gives a diff with an empty original', async () => {
    await expect(diff({uri: FOO, status: '?', staged: false})).resolves.toEqual({
      uri: FOO,
      original: '',
      modified: 'new\n',
    });
    expect(proc.execFile).not.toHaveBeenCalled();
    proc.execFile.mockResolvedValue(fail("fatal: invalid object name 'HEAD'."));
    await expect(diff({uri: FOO, status: 'A', staged: true})).resolves.toMatchObject({original: ''});
    proc.execFile.mockResolvedValue(ok('old\n'));
    await expect(diff({uri: FOO, status: 'M', staged: false})).resolves.toMatchObject({
      original: 'old\n',
      modified: 'new\n',
    });
    expect(gitArgs()[1]).toEqual(['show', 'HEAD:./foo.ts']);
  });

  test('log on an unborn HEAD is empty; elsewhere it parses hash and subject', async () => {
    proc.execFile.mockResolvedValue(fail("fatal: your current branch 'main' does not have any commits yet"));
    await expect(log()).resolves.toEqual([]);
    proc.execFile.mockResolvedValue(ok('abc1234\tdocs: tab\there\n'));
    await expect(log()).resolves.toEqual([{hash: 'abc1234', subject: 'docs: tab\there'}]);
  });

  test('discard makes no git call until confirmed; cancel leaves everything alone', async () => {
    const tracked = {uri: FOO, status: 'M' as const, staged: false};
    const untracked = {uri: `file://${ROOT}/junk.txt`, status: '?' as const, staged: false};
    let answer!: (yes: boolean) => void;
    const confirm = jest.fn(() => new Promise<boolean>(resolve => (answer = resolve)));
    proc.execFile.mockResolvedValue(ok());
    const pending = discard([tracked, untracked], confirm);
    await Promise.resolve();
    expect(confirm).toHaveBeenCalledWith(['foo.ts', 'junk.txt']);
    expect(proc.execFile).not.toHaveBeenCalled();
    answer(false);
    await pending;
    expect(proc.execFile).not.toHaveBeenCalled();
    await discard([tracked, untracked], async () => true);
    expect(gitArgs()).toEqual([
      ['clean', '-fdq', '--', 'junk.txt'],
      ['restore', '--', 'foo.ts'],
      ['status', '--porcelain=v2', '--branch'],
    ]);
  });

  test('a repo whose config runs commands is refused before any other git call', async () => {
    proc.execFile.mockImplementation(async (_f: string, args: readonly string[]) =>
      isVet(args) ? ok('core.bare\ncore.fsmonitor\nfilter.lfs.clean\n') : ok('# branch.head main\n'),
    );
    await expect(refreshScm()).resolves.toMatchObject({error: expect.stringMatching(/core\.fsmonitor, filter\.lfs\.clean/)});
    expect(gitCalls()).toEqual([]);
  });

  test('git arguments use the path git reported, never the decoded uri', async () => {
    proc.execFile.mockResolvedValue(ok('? 50%.txt\n? a%20b.txt\n'));
    const {changes} = await refreshScm();
    proc.execFile.mockClear();
    await stage(changes);
    expect(gitArgs()[0]).toEqual(['add', '-A', '--', '50%.txt', 'a%20b.txt']);
  });

  test('discard still syncs and refreshes when restore fails after clean', async () => {
    proc.execFile.mockImplementation(async (_f: string, args: readonly string[]) =>
      sub(args) === 'restore' ? fail('error: pathspec') : ok(''),
    );
    const tracked = {uri: FOO, path: 'foo.ts', status: 'M' as const, staged: false};
    const junk = {uri: `file://${ROOT}/junk.txt`, path: 'junk.txt', status: '?' as const, staged: false};
    await expect(discard([tracked, junk], async () => true)).rejects.toThrow(/pathspec/);
    expect(syncPosix).toHaveBeenCalled();
    expect(gitCalls()).toEqual(['clean', 'restore', 'status']);
  });

  test('missing git sets an error and empty changes', async () => {
    proc.which.mockRejectedValue(new Error('not found'));
    await expect(refreshScm()).resolves.toEqual({
      branch: null,
      ahead: 0,
      behind: 0,
      changes: [],
      error: 'git missing',
      code: 'GIT',
    });
    expect(proc.execFile).not.toHaveBeenCalled();
  });
});

const hasGit = spawnSync('git', ['--version']).status === 0;

(hasGit ? describe : describe.skip)('G-SCM integration (desktop git)', () => {
  let dir: string;
  let home: string;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'brcode-scm-'));
    home = mkdtempSync(join(tmpdir(), 'brcode-home-'));
    proc.which.mockReset().mockResolvedValue('git');
    // The device env (gitEnv): an isolated HOME and no system config.
    proc.execFile.mockReset().mockImplementation(async (file: string, args: string[], cwd: string) => {
      const r = spawnSync(file, args, {
        cwd,
        encoding: 'utf8',
        env: {...env, HOME: home, GIT_CONFIG_NOSYSTEM: '1', XDG_CONFIG_HOME: home},
      });
      return {stdout: r.stdout, stderr: r.stderr, exitCode: r.status ?? 1};
    });
    await setup(dir);
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
    rmSync(dir, {recursive: true, force: true});
    rmSync(home, {recursive: true, force: true});
  });

  test('init, stage, commit and log return the subject', async () => {
    await expect(refreshScm()).resolves.toMatchObject({code: 'NO_REPO'});
    await initScm();
    writeFileSync(join(dir, 'README.md'), '# demo\n');
    const readme = {uri: `file://${dir}/README.md`, path: 'README.md', status: '?' as const, staged: false};
    expect((await refreshScm()).changes).toEqual([readme]);
    expect((await stage([readme])).changes).toEqual([{...readme, status: 'A', staged: true}]);
    expect((await unstage([readme])).changes).toEqual([readme]);
    await stage([readme]);
    await expect(commit('docs')).rejects.toMatchObject({code: 'NEEDS_IDENTITY'});
    await setIdentity('smoke', 'smoke@example.invalid');
    await expect(commit('docs')).resolves.toMatchObject({changes: []});
    await expect(log()).resolves.toEqual([{hash: expect.stringMatching(/^[0-9a-f]+$/), subject: 'docs'}]);
  });
});
