/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerFiles, type SafFs} from '../../core/files';
import {registerWorkspace} from '../../core/workspace';
import {registerWorkingCopy} from '../../core/workingCopy';
import {closeFolder, openFolder} from '../workspace';
import {getMirrorStatus, registerMirror, syncPosix, syncWorkspace} from '../mirror';
import {isDirty, saveActive, syncOpened} from '../workingCopy';
import {memoryMirror} from './fixtures/memoryMirror';

const FILES = '/data/user/0/com.brcode.app/files';
const TREE_A = 'content://com.android.externalstorage.documents/tree/primary%3ADownload%2Fdemo';
const TREE_B = 'content://com.android.externalstorage.documents/tree/primary%3ADownload%2Fother';
const ROOT_A = `${FILES}/workspaces/aaaaaaaaaaaaaaaa`;
const ROOT_B = `${FILES}/workspaces/bbbbbbbbbbbbbbbb`;
const MANIFEST_A = `${ROOT_A}.manifest.json`;

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn((tree: string) =>
      tree.endsWith('demo')
        ? '/data/user/0/com.brcode.app/files/workspaces/aaaaaaaaaaaaaaaa'
        : '/data/user/0/com.brcode.app/files/workspaces/bbbbbbbbbbbbbbbb',
    ),
  },
}));

const noSaf: SafFs = {
  listChildren: async () => [],
  readFile: async () => '',
  writeFile: async () => {},
  createFile: async (_t, _d, name) => ({name, uri: name, isDirectory: false}),
  deleteEntry: async () => {},
};

let mem: ReturnType<typeof memoryMirror>;

async function boot(opts?: {nullMtimeRoots?: string[]}) {
  await closeFolder();
  disposeServices();
  bootServices();
  registerWorkspace();
  registerWorkingCopy();
  mem = memoryMirror(opts);
  mem.root(TREE_A);
  mem.root(TREE_B);
  mem.root(ROOT_A);
  mem.root(ROOT_B);
  registerFiles({saf: noSaf, posix: mem.posix});
  registerMirror(mem.fs);
  await openFolder(TREE_A);
}

// toEqual walks a 5 MB array for a minute; a plain loop is instant.
function sameBytes(a: Uint8Array | undefined, b: Uint8Array): boolean {
  return !!a && a.length === b.length && a.every((v, i) => v === b[i]);
}

function files(root: string) {
  return mem.paths(root).filter(p => !mem.isDir(root, p));
}

describe('G-MIRROR three-way sync', () => {
  beforeEach(() => boot());

  afterEach(async () => {
    jest.restoreAllMocks();
    await closeFolder();
    disposeServices();
  });

  test('two workspaces get different posixRoots and stay isolated', async () => {
    mem.put(TREE_A, 'a.txt', 'A');
    await syncWorkspace();
    mem.put(ROOT_A, 'only-in-a.txt', 'x');
    await syncPosix();
    expect(mem.text(TREE_A, 'only-in-a.txt')).toBe('x');

    const b = await openFolder(TREE_B);
    expect(b.posixRoot).toBe(`file://${ROOT_B}`);
    await syncWorkspace();
    expect(files(ROOT_B)).toEqual([]);
    expect(files(TREE_B)).toEqual([]);
    expect(files(ROOT_A)).toEqual(['a.txt', 'only-in-a.txt']);
  });

  test('migration: stray files in the old shared filesDir root are never synced', async () => {
    mem.put(FILES, 'stray.txt', 'old shared root');
    mem.put(TREE_A, 'a.txt', 'A');
    await syncWorkspace();
    await syncPosix();
    expect(files(TREE_A)).toEqual(['a.txt']);
    expect(files(ROOT_A)).toEqual(['a.txt']);
  });

  test('first open copies a 5 MB binary and a nested empty dir byte-exact', async () => {
    const blob = new Uint8Array(5 * 1024 * 1024);
    for (let i = 0; i < blob.length; i++) {
      blob[i] = (i * 31 + 7) & 0xff;
    }
    blob[0] = 0xff; // never valid UTF-8
    mem.put(TREE_A, 'bin/blob.bin', blob);
    mem.mkdir(TREE_A, 'a/b/empty');
    const report = await syncWorkspace();
    expect(report.errors).toEqual([]);
    expect(sameBytes(mem.bytes(ROOT_A, 'bin/blob.bin'), blob)).toBe(true);
    expect(mem.isDir(ROOT_A, 'a/b/empty')).toBe(true);
    expect(sameBytes(mem.bytes(TREE_A, 'bin/blob.bin'), blob)).toBe(true);
  });

  test('a POSIX delete of a manifested file unchanged in SAF deletes it in SAF', async () => {
    mem.put(TREE_A, 'a.txt', 'A');
    mem.put(TREE_A, 'b.txt', 'B');
    await syncWorkspace();
    mem.del(ROOT_A, 'a.txt');
    await syncWorkspace();
    expect(files(TREE_A)).toEqual(['b.txt']);
    expect(files(ROOT_A)).toEqual(['b.txt']);
  });

  test('a SAF delete of a manifested file unchanged in POSIX deletes it in POSIX', async () => {
    mem.put(TREE_A, 'a.txt', 'A');
    mem.put(TREE_A, 'b.txt', 'B');
    await syncWorkspace();
    mem.del(TREE_A, 'a.txt');
    const report = await syncWorkspace();
    expect(report.errors).toEqual([]);
    expect(files(ROOT_A)).toEqual(['b.txt']);
    expect(files(TREE_A)).toEqual(['b.txt']);
  });

  test.each([
    ['SAF', 'POSIX', TREE_A, ROOT_A],
    ['POSIX', 'SAF', ROOT_A, TREE_A],
  ])('deleted in %s while edited in %s: the edit is kept and copied back (R1)', async (_d, _e, gone, edited) => {
    mem.put(TREE_A, 'a.txt', 'base');
    await syncWorkspace();
    mem.del(gone, 'a.txt');
    mem.put(edited, 'a.txt', 'edited');
    const report = await syncWorkspace();
    expect(report.errors).toEqual([]);
    expect(report.conflicts).toEqual([]);
    expect(mem.text(TREE_A, 'a.txt')).toBe('edited');
    expect(mem.text(ROOT_A, 'a.txt')).toBe('edited');
  });

  test.each([
    ['SAF', 'POSIX', TREE_A, ROOT_A],
    ['POSIX', 'SAF', ROOT_A, TREE_A],
  ])('a dir deleted in %s while it gained a child in %s is kept with no error', async (_d, _g, gone, grew) => {
    mem.put(TREE_A, 'd/old.txt', 'old');
    await syncWorkspace();
    mem.del(gone, 'd');
    mem.put(grew, 'd/new.txt', 'new');
    const report = await syncWorkspace();
    expect(report.errors).toEqual([]);
    expect(getMirrorStatus().lastSyncError).toBeUndefined();
    for (const root of [TREE_A, ROOT_A]) {
      expect(mem.isDir(root, 'd')).toBe(true);
      expect(files(root)).toEqual(['d/new.txt']);
    }
    await syncWorkspace();
    expect(files(TREE_A)).toEqual(['d/new.txt']);
    expect(files(ROOT_A)).toEqual(['d/new.txt']);
    expect(JSON.parse(mem.texts.get(MANIFEST_A) as string).entries.d).toBeTruthy();
  });

  test('a SAF copy that fails mid-stream never lets partial bytes win the next sync', async () => {
    mem.put(TREE_A, 'a.txt', 'v1');
    await syncWorkspace();
    mem.put(ROOT_A, 'a.txt', 'v2 from the terminal');
    mem.put(ROOT_A, 'new.txt', 'brand new file');
    const copy = mem.fs.copy;
    jest.spyOn(mem.fs, 'copy').mockImplementation(async (sr, rel, dr, drel) => {
      if (dr !== TREE_A) {
        return copy(sr, rel, dr, drel);
      }
      // What mirrorCopy must leave behind: "wt" truncated the doc, the stream died, the partial doc is dropped.
      mem.put(dr, drel, 'v2');
      mem.del(dr, drel);
      throw new Error('EIO mid-stream');
    });
    const failed = await syncWorkspace();
    expect(failed.errors.map(e => e.path).sort()).toEqual(['a.txt', 'new.txt']);
    jest.restoreAllMocks();

    const report = await syncWorkspace();
    expect(report.errors).toEqual([]);
    expect(report.conflicts).toEqual([]);
    expect(mem.text(ROOT_A, 'a.txt')).toBe('v2 from the terminal');
    expect(mem.text(TREE_A, 'a.txt')).toBe('v2 from the terminal');
    expect(mem.text(ROOT_A, 'new.txt')).toBe('brand new file');
    expect(mem.text(TREE_A, 'new.txt')).toBe('brand new file');
  });

  test('a SAF file absent from manifest and POSIX is copied, never deleted (R1)', async () => {
    mem.put(TREE_A, 'a.txt', 'A');
    await syncWorkspace();
    mem.put(TREE_A, 'new.txt', 'from another app');
    await syncPosix();
    expect(mem.text(TREE_A, 'new.txt')).toBe('from another app');
    await syncWorkspace();
    expect(mem.text(TREE_A, 'new.txt')).toBe('from another app');
    expect(mem.text(ROOT_A, 'new.txt')).toBe('from another app');
  });

  test('both sides changed: SAF wins outside .git with a conflict copy; POSIX wins inside .git', async () => {
    mem.put(TREE_A, 'a.txt', 'base');
    mem.put(TREE_A, '.git/HEAD', 'ref: refs/heads/main');
    await syncWorkspace();
    mem.put(TREE_A, 'a.txt', 'saf edit');
    mem.put(ROOT_A, 'a.txt', 'posix edit!');
    mem.put(TREE_A, '.git/HEAD', 'ref: refs/heads/saf');
    mem.put(ROOT_A, '.git/HEAD', 'ref: refs/heads/posix');
    const report = await syncWorkspace();

    expect(mem.text(ROOT_A, 'a.txt')).toBe('saf edit');
    expect(mem.text(TREE_A, 'a.txt')).toBe('saf edit');
    expect(mem.text(ROOT_A, 'a.txt.brcode-conflict')).toBe('posix edit!');
    expect(mem.text(TREE_A, 'a.txt.brcode-conflict')).toBe('posix edit!');
    expect(mem.text(TREE_A, '.git/HEAD')).toBe('ref: refs/heads/posix');
    expect(mem.text(ROOT_A, '.git/HEAD')).toBe('ref: refs/heads/posix');
    expect(mem.paths(TREE_A).some(p => p.startsWith('.git/') && p.endsWith('.brcode-conflict'))).toBe(false);
    expect(report.conflicts).toEqual(['a.txt.brcode-conflict']);
    expect(getMirrorStatus().conflicts).toEqual(['a.txt.brcode-conflict']);
  });

  test('a second conflict never overwrites an existing conflict copy', async () => {
    mem.put(TREE_A, 'a.txt', 'base');
    await syncWorkspace();
    mem.put(TREE_A, 'a.txt', 'saf 1');
    mem.put(ROOT_A, 'a.txt', 'posix 1!');
    await syncWorkspace();
    mem.put(TREE_A, 'a.txt', 'saf 2');
    mem.put(ROOT_A, 'a.txt', 'posix 2!!');
    const report = await syncWorkspace();

    expect(mem.text(TREE_A, 'a.txt.brcode-conflict')).toBe('posix 1!');
    expect(mem.text(ROOT_A, 'a.txt.brcode-conflict')).toBe('posix 1!');
    expect(mem.text(TREE_A, 'a.txt.brcode-conflict-2')).toBe('posix 2!!');
    expect(mem.text(ROOT_A, 'a.txt.brcode-conflict-2')).toBe('posix 2!!');
    expect(report.conflicts).toEqual(['a.txt.brcode-conflict-2']);
  });

  test('an unreadable SAF file records a per-path error and the rest still sync', async () => {
    mem.put(TREE_A, 'bad.bin', 'locked');
    mem.put(TREE_A, 'good.txt', 'ok');
    const copy = mem.fs.copy;
    jest.spyOn(mem.fs, 'copy').mockImplementation(async (sr, rel, dr, drel) => {
      if (rel === 'bad.bin') {
        throw new Error('EACCES bad.bin');
      }
      return copy(sr, rel, dr, drel);
    });
    await syncWorkspace();
    expect(mem.text(ROOT_A, 'good.txt')).toBe('ok');
    const status = getMirrorStatus();
    expect(status.errors).toEqual([{path: 'bad.bin', reason: expect.stringContaining('EACCES')}]);
    expect(status.lastSyncError).toBeTruthy();
  });

  test('a path that errored in sync N is not deleted in sync N+1 (R1)', async () => {
    mem.put(TREE_A, 'bad.bin', 'locked');
    mem.put(TREE_A, 'good.txt', 'ok');
    const copy = mem.fs.copy;
    let failing = true;
    jest.spyOn(mem.fs, 'copy').mockImplementation(async (sr, rel, dr, drel) => {
      if (failing && rel === 'bad.bin') {
        throw new Error('EACCES');
      }
      return copy(sr, rel, dr, drel);
    });
    await syncWorkspace();
    await syncWorkspace();
    await syncPosix();
    expect(mem.text(TREE_A, 'bad.bin')).toBe('locked');
    failing = false;
    await syncWorkspace();
    expect(mem.text(TREE_A, 'bad.bin')).toBe('locked');
    expect(mem.text(ROOT_A, 'bad.bin')).toBe('locked');
    expect(getMirrorStatus().errors).toEqual([]);
  });

  test('a sync killed midway leaves the manifest untouched and the re-sync deletes nothing', async () => {
    mem.put(TREE_A, 'a.txt', 'A');
    await syncWorkspace();
    const before = mem.texts.get(MANIFEST_A);
    expect(before).toBeTruthy();
    for (const n of ['b', 'c', 'd', 'e', 'f']) {
      mem.put(TREE_A, `${n}.txt`, n);
    }
    const write = jest.spyOn(mem.fs, 'writeTextAtomic');
    let copies = 0;
    const copy = mem.fs.copy;
    jest.spyOn(mem.fs, 'copy').mockImplementation(async (...args) => {
      copies++;
      return copy(...args);
    });
    const killed = await syncWorkspace({isCancelled: () => copies >= 2});
    expect(killed.cancelled).toBe(true);
    expect(getMirrorStatus().lastSyncError).toBe('Sync cancelled');
    expect(write).not.toHaveBeenCalled();
    expect(mem.texts.get(MANIFEST_A)).toBe(before);

    await syncWorkspace();
    expect(files(TREE_A)).toEqual(['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt', 'f.txt']);
    expect(files(ROOT_A)).toEqual(files(TREE_A));
    expect(getMirrorStatus().lastSyncError).toBeUndefined();
  });

  test('a POSIX subdirectory whose listing throws deletes nothing in SAF', async () => {
    mem.put(TREE_A, 'src/a.ts', 'a');
    mem.put(TREE_A, 'src/b.ts', 'b');
    mem.put(TREE_A, 'top.txt', 't');
    await syncWorkspace();
    const list = mem.fs.list;
    jest.spyOn(mem.fs, 'list').mockImplementation(async root => {
      const real = await list(root);
      if (root !== ROOT_A) {
        return real;
      }
      return {
        entries: real.entries.filter(e => !e.path.startsWith('src/')),
        errors: [{path: 'src', reason: 'EACCES'}],
      };
    });
    await syncWorkspace();
    await syncPosix();
    expect(files(TREE_A)).toEqual(['src/a.ts', 'src/b.ts', 'top.txt']);
    jest.restoreAllMocks();
    await syncWorkspace();
    expect(files(TREE_A)).toEqual(['src/a.ts', 'src/b.ts', 'top.txt']);
  });

  test('an unlistable root aborts with no writes and sets lastSyncError', async () => {
    mem.put(TREE_A, 'a.txt', 'A');
    const list = mem.fs.list;
    jest.spyOn(mem.fs, 'list').mockImplementation(async root => {
      if (root === TREE_A) {
        throw new Error('SecurityException: permission revoked');
      }
      return list(root);
    });
    const spies = (['copy', 'remove', 'mkdir', 'writeTextAtomic'] as const).map(m =>
      jest.spyOn(mem.fs, m),
    );
    const report = await syncWorkspace();
    expect(report.aborted).toContain('permission revoked');
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
    }
    expect(getMirrorStatus().lastSyncError).toContain('permission revoked');
    expect(files(ROOT_A)).toEqual([]);
  });

  test('a POSIX-only change survives a reopen and is copied to SAF, not overwritten', async () => {
    mem.put(TREE_A, 'a.txt', 'v1');
    await syncWorkspace();
    mem.put(ROOT_A, 'a.txt', 'v2 from terminal');
    await closeFolder();
    await openFolder(TREE_A);
    const report = await syncWorkspace();
    expect(report.conflicts).toEqual([]);
    expect(mem.text(TREE_A, 'a.txt')).toBe('v2 from terminal');
    expect(mem.text(ROOT_A, 'a.txt')).toBe('v2 from terminal');
  });

  test('identical unmanifested files on both sides are recorded with no conflict copy', async () => {
    mem.put(TREE_A, 'same.txt', 'identical');
    mem.put(ROOT_A, 'same.txt', 'identical');
    const report = await syncWorkspace();
    expect(report.conflicts).toEqual([]);
    expect(mem.paths(TREE_A)).toEqual(['same.txt']);
    expect(JSON.parse(mem.texts.get(MANIFEST_A) as string).entries['same.txt']).toBeTruthy();
    mem.put(ROOT_A, 'same.txt', 'edited in posix');
    await syncWorkspace();
    expect(mem.text(TREE_A, 'same.txt')).toBe('edited in posix');
  });

  test('.brcode/cache is never mirrored', async () => {
    mem.put(ROOT_A, '.brcode/cache/blob', 'cache');
    mem.put(ROOT_A, '.brcode/settings.json', '{}');
    await syncWorkspace();
    expect(mem.text(TREE_A, '.brcode/settings.json')).toBe('{}');
    expect(mem.text(TREE_A, '.brcode/cache/blob')).toBeUndefined();
  });

  test('the POSIX-scoped sync pushes a POSIX-created file without listing SAF', async () => {
    mem.put(TREE_A, 'a.txt', 'A');
    mem.put(TREE_A, 'gone.txt', 'G');
    await syncWorkspace();
    mem.put(ROOT_A, 'made-by-node.js', 'console.log(1)');
    mem.del(ROOT_A, 'gone.txt');
    const list = jest.spyOn(mem.fs, 'list');
    const report = await syncPosix();
    expect(report.errors).toEqual([]);
    expect(list.mock.calls.map(c => c[0])).toEqual([ROOT_A]);
    expect(mem.text(TREE_A, 'made-by-node.js')).toBe('console.log(1)');
    expect(files(TREE_A)).toEqual(['a.txt', 'made-by-node.js']);
  });
});

describe('G-MIRROR null-mtime provider', () => {
  beforeEach(() => boot({nullMtimeRoots: [TREE_A]}));

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('a same-size SAF edit is detected through the stored sha256', async () => {
    mem.put(TREE_A, 'a.txt', 'aaaa');
    await syncWorkspace();
    expect(JSON.parse(mem.texts.get(MANIFEST_A) as string).entries['a.txt'].sha256).toBeTruthy();
    mem.put(TREE_A, 'a.txt', 'bbbb');
    await syncWorkspace();
    expect(mem.text(ROOT_A, 'a.txt')).toBe('bbbb');
  });
});

describe('G-MIRROR save path', () => {
  const DOC_A = `${TREE_A}/document/primary%3ADownload%2Fdemo%2Fa.txt`;

  beforeEach(() => boot());

  afterEach(async () => {
    jest.restoreAllMocks();
    await closeFolder();
    disposeServices();
  });

  test('saving one file syncs only that file', async () => {
    mem.put(TREE_A, 'a.txt', 'v1');
    mem.put(TREE_A, 'b.txt', 'b1');
    await syncWorkspace();
    mem.put(TREE_A, 'b.txt', 'b2 from another app');
    const list = jest.spyOn(mem.fs, 'list');
    await expect(saveActive({uri: DOC_A, text: 'mine'})).resolves.toEqual({ok: true});
    expect(list).not.toHaveBeenCalled();
    expect(mem.text(TREE_A, 'a.txt')).toBe('mine');
    expect(mem.text(ROOT_A, 'a.txt')).toBe('mine');
    expect(mem.text(ROOT_A, 'b.txt')).toBe('b1');
  });

  test('a SAF copy changed since the manifest is kept and the buffer becomes a conflict copy', async () => {
    mem.put(TREE_A, 'a.txt', 'v1');
    await syncWorkspace();
    mem.put(TREE_A, 'a.txt', 'theirs');
    await expect(saveActive({uri: DOC_A, text: 'mine'})).resolves.toEqual({
      ok: true,
      conflict: 'a.txt.brcode-conflict',
    });
    expect(mem.text(TREE_A, 'a.txt')).toBe('theirs');
    expect(mem.text(ROOT_A, 'a.txt')).toBe('theirs');
    expect(mem.text(TREE_A, 'a.txt.brcode-conflict')).toBe('mine');
    expect(mem.text(ROOT_A, 'a.txt.brcode-conflict')).toBe('mine');
  });

  test('the first save of a file another app created or changed after the sync is a plain save once it was opened', async () => {
    mem.put(TREE_A, 'b.txt', 'b1');
    await syncWorkspace();
    mem.put(TREE_A, 'a.txt', '');
    mem.put(TREE_A, 'b.txt', 'b2 from another app');
    await syncOpened(DOC_A);
    await syncOpened(DOC_A.replace('a.txt', 'b.txt'));
    await expect(saveActive({uri: DOC_A, text: 'abc'})).resolves.toEqual({ok: true});
    await expect(saveActive({uri: DOC_A.replace('a.txt', 'b.txt'), text: 'mine'})).resolves.toEqual({ok: true});
    expect(mem.text(TREE_A, 'a.txt')).toBe('abc');
    expect(mem.text(TREE_A, 'b.txt')).toBe('mine');
    expect(mem.paths(TREE_A).sort()).toEqual(['a.txt', 'b.txt']);
  });

  test('a change by another app after the file was opened is still a conflict', async () => {
    await syncWorkspace();
    mem.put(TREE_A, 'a.txt', 'v1');
    await syncOpened(DOC_A);
    mem.put(TREE_A, 'a.txt', 'theirs');
    await expect(saveActive({uri: DOC_A, text: 'mine'})).resolves.toEqual({ok: true, conflict: 'a.txt.brcode-conflict'});
    expect(mem.text(TREE_A, 'a.txt')).toBe('theirs');
  });

  test('opening a file never deletes it, never pushes a terminal edit and never settles a conflict', async () => {
    mem.put(TREE_A, 'a.txt', 'v1');
    mem.put(TREE_A, 'b.txt', 'v1');
    mem.put(TREE_A, 'c.txt', 'v1');
    await syncWorkspace();
    await mem.fs.remove(ROOT_A, 'a.txt');
    mem.put(ROOT_A, 'b.txt', 'v2 from terminal');
    mem.put(ROOT_A, 'c.txt', 'v2 from terminal');
    mem.put(TREE_A, 'c.txt', 'v3 from another app');
    for (const name of ['a.txt', 'b.txt', 'c.txt']) {
      await syncOpened(DOC_A.replace('a.txt', name));
    }
    expect(mem.paths(TREE_A).sort()).toEqual(['a.txt', 'b.txt', 'c.txt']);
    expect(mem.text(TREE_A, 'b.txt')).toBe('v1');
    expect(mem.text(ROOT_A, 'c.txt')).toBe('v2 from terminal');
  });

  test('a save whose SAF push fails stays dirty and throws', async () => {
    mem.put(TREE_A, 'a.txt', 'v1');
    await syncWorkspace();
    jest.spyOn(mem.fs, 'copy').mockRejectedValue(new Error('ENOSPC'));
    await expect(saveActive({uri: DOC_A, text: 'mine'})).rejects.toThrow('ENOSPC');
    expect(mem.text(TREE_A, 'a.txt')).toBe('v1');
    expect(isDirty(DOC_A)).toBe(true);
  });
});
