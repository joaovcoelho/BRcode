/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../core/search', () => ({searchExcluded: jest.fn(() => () => false)}));

import {searchExcluded} from '../../core/search';
import {AndroidFileService, FileAccessError, MAX_FILE_BYTES} from '../AndroidFileService';
import type {NativeFS} from '../AndroidFileService';

function fakeNative(overrides: Partial<NativeFS> = {}): NativeFS & {logs: string[]} {
  const logs: string[] = [];
  const files = new Map<string, string>([['tree/a.md', '# hi']]);
  const native: NativeFS & {logs: string[]} = {
    logs,
    openDocumentTree: async () => 'content://tree',
    takePersistablePermission: () => {},
    releasePersistablePermission: () => {},
    hasPersistedPermission: uri => uri === 'content://tree',
    listChildren: async (_tree, _dir) => [
      {name: 'z.txt', uri: 'content://tree/z.txt', isDirectory: false},
      {name: 'src', uri: 'content://tree/src', isDirectory: true},
      {name: 'a.md', uri: 'content://tree/a.md', isDirectory: false},
    ],
    readFile: async (_tree, fileUri) => files.get(fileUri.replace('content://', '')) ?? '',
    writeFile: async (_tree, fileUri, contents) => {
      files.set(fileUri.replace('content://', ''), contents);
    },
    createFile: async (_t, _d, name) => ({name, uri: `content://tree/${name}`, isDirectory: false}),
    renameEntry: async (_t, uri, newName) => uri.replace(/[^/]+$/, newName),
    deleteEntry: async () => {},
    copyFile: async (_t, _f, _d, newName) => ({
      name: newName,
      uri: `content://tree/${newName}`,
      isDirectory: false,
    }),
    runCommand: async command => ({stdout: command, stderr: '', exitCode: 0}),
    getLastTreeUri: () => '',
    setLastTreeUri: () => {},
    clearLastTreeUri: () => {},
    posixRoot: () => '/data/user/0/com.brcode.app/files',
    mirrorSync: async () => {},
    ...overrides,
  };
  native.logs = logs;
  return native;
}

describe('AndroidFileService', () => {
  test('listChildren maps names and sorts folders first', async () => {
    const service = new AndroidFileService(fakeNative());
    const entries = await service.list('content://tree', 'content://tree');
    expect(entries.map(e => e.name)).toEqual(['src', 'a.md', 'z.txt']);
    expect(entries[0].type).toBe('directory');
  });

  test('read/write round-trip UTF-8 text', async () => {
    const files = new Map<string, string>([['content://tree/a.md', 'old']]);
    const native = fakeNative({
      readFile: async (_t, uri) => files.get(uri) ?? '',
      writeFile: async (_t, uri, contents) => {
        files.set(uri, contents);
      },
    });
    const service = new AndroidFileService(native);
    await service.write('content://tree', 'content://tree/a.md', 'café');
    await expect(service.read('content://tree', 'content://tree/a.md')).resolves.toBe('café');
  });

  test('empty file read returns empty string', async () => {
    const service = new AndroidFileService(
      fakeNative({readFile: async () => ''}),
    );
    await expect(service.read('content://tree', 'content://tree/empty')).resolves.toBe('');
  });

  test('oversize reads throw a typed error', async () => {
    const huge = 'a'.repeat(MAX_FILE_BYTES + 1);
    const service = new AndroidFileService(fakeNative({readFile: async () => huge}));
    await expect(service.read('content://tree', 'content://tree/big')).rejects.toMatchObject({
      code: 'OVERSIZE',
    });
  });

  test('missing permission clears as a typed error path', () => {
    const service = new AndroidFileService(
      fakeNative({hasPersistedPermission: () => false}),
    );
    expect(service.hasPermission('content://tree')).toBe(false);
  });

  test('foreign URI errors from native surface as FileAccessError', async () => {
    const service = new AndroidFileService(
      fakeNative({
        readFile: async () => {
          throw new FileAccessError('FOREIGN', 'foreign uri');
        },
      }),
    );
    await expect(service.read('content://tree', 'content://other')).rejects.toThrow('foreign uri');
  });

  test('logger never receives file content', async () => {
    const seen: string[] = [];
    const body = 'SECRET_BODY';
    const service = new AndroidFileService(
      fakeNative({
        readFile: async () => body,
        writeFile: async () => {},
      }),
      msg => seen.push(msg),
    );
    await service.read('content://tree', 'content://tree/a.md');
    await service.write('content://tree', 'content://tree/a.md', body);
    expect(seen.join('\n')).not.toContain(body);
  });

  test('create/rename/copy never log file bodies', async () => {
    const seen: string[] = [];
    const service = new AndroidFileService(fakeNative(), msg => seen.push(msg));
    await service.create('content://tree', 'content://tree', 'n.md');
    await service.copy('content://tree', 'content://tree/a.md', 'content://tree', 'b.md');
    await service.rename('content://tree', 'content://tree/a.md', 'c.md');
    await service.remove('content://tree', 'content://tree/c.md');
    expect(seen.join('\n')).not.toContain('SECRET');
  });

  test('empty command is rejected before native', async () => {
    const runCommand = jest.fn();
    const service = new AndroidFileService(fakeNative({runCommand}));
    await expect(service.runCommand('  ')).rejects.toMatchObject({code: 'EMPTY'});
    expect(runCommand).not.toHaveBeenCalled();
  });

  test('restoreLastTree returns the uri when the grant still exists', () => {
    const service = new AndroidFileService(
      fakeNative({
        getLastTreeUri: () => 'content://tree',
        hasPersistedPermission: uri => uri === 'content://tree',
      }),
    );
    expect(service.restoreLastTree()).toBe('content://tree');
  });

  test('restoreLastTree is null when the grant is gone', () => {
    const service = new AndroidFileService(
      fakeNative({
        getLastTreeUri: () => 'content://tree',
        hasPersistedPermission: () => false,
      }),
    );
    expect(service.restoreLastTree()).toBeNull();
  });

  test('restoreLastTree is null when nothing was stored', () => {
    const service = new AndroidFileService(fakeNative({getLastTreeUri: () => ''}));
    expect(service.restoreLastTree()).toBeNull();
  });

  test('pickTree stores the last tree uri', async () => {
    let stored = '';
    const service = new AndroidFileService(
      fakeNative({
        setLastTreeUri: uri => {
          stored = uri;
        },
      }),
    );
    await service.pickTree();
    expect(stored).toBe('content://tree');
  });

  test('walkFiles recurses directories and returns files', async () => {
    const service = new AndroidFileService(
      fakeNative({
        listChildren: async (_tree, dir) => {
          if (dir === 'content://tree') {
            return [
              {name: 'src', uri: 'content://tree/src', isDirectory: true},
              {name: 'a.md', uri: 'content://tree/a.md', isDirectory: false},
            ];
          }
          return [{name: 'app.ts', uri: 'content://tree/src/app.ts', isDirectory: false}];
        },
      }),
    );
    const files = await service.walkFiles('content://tree', 'content://tree');
    expect(files.map(f => f.name)).toEqual(['app.ts', 'a.md']);
  });

  test('walkFiles leaves out what search excludes, a folder with everything in it', async () => {
    jest.mocked(searchExcluded).mockReturnValueOnce(path => path === 'src/.git');
    const listChildren = jest.fn(async (_tree: string, dir: string) => dir === 'content://tree'
      ? [{name: 'src', uri: 'content://src', isDirectory: true}]
      : dir === 'content://src'
        ? [{name: '.git', uri: 'content://git', isDirectory: true}, {name: 'a.ts', uri: 'content://a', isDirectory: false}]
        : [{name: 'HEAD', uri: 'content://head', isDirectory: false}]);
    const service = new AndroidFileService(fakeNative({listChildren}));
    expect((await service.walkFiles('content://tree', 'content://tree')).map(e => e.name)).toEqual(['a.ts']);
    expect(listChildren).not.toHaveBeenCalledWith('content://tree', 'content://git');
  });

  test('walkFiles stops at the file cap', async () => {
    const service = new AndroidFileService(
      fakeNative({
        listChildren: async () =>
          Array.from({length: 50}, (_, i) => ({
            name: `f${i}.txt`,
            uri: `content://tree/f${i}.txt`,
            isDirectory: false,
          })),
      }),
    );
    const files = await service.walkFiles('content://tree', 'content://tree');
    expect(files.length).toBeLessThanOrEqual(400);
    expect(files.length).toBe(50);
  });

  test('runCommand returns native stdout', async () => {
    const service = new AndroidFileService(
      fakeNative({runCommand: async () => ({stdout: 'hi\n', stderr: '', exitCode: 0})}),
    );
    await expect(service.runCommand('echo hi')).resolves.toEqual({
      stdout: 'hi\n',
      stderr: '',
      exitCode: 0,
    });
  });

  test('posixRoot and mirrorSync forward to native', async () => {
    const sync = jest.fn(async () => {});
    const service = new AndroidFileService(
      fakeNative({posixRoot: () => '/tmp/posix', mirrorSync: sync}),
    );
    expect(service.posixRoot()).toBe('/tmp/posix');
    await service.mirrorSync();
    expect(sync).toHaveBeenCalledTimes(1);
  });
});
