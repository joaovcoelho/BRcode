/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {FileError, memoryPosix, registerFiles} from '../../core/files';
import {registerWorkspace} from '../../core/workspace';
import {posixConfigFs, registerConfiguration} from '../../core/configuration';
import {getConfiguration} from '../configuration';
import {closeFolder, openFolder} from '../workspace';
import {list, mkdir, read, stat, write} from '../files';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = '/data/user/0/com.brcode.app/files';
const NOTE = `${GRANT}/document/primary%3AProj%2Fnote.md`;

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

function fakeSaf() {
  const files = new Map<string, string>([[NOTE, 'hello']]);
  const dirs = new Map<string, Array<{name: string; uri: string; isDirectory: boolean}>>([
    [GRANT, [{name: 'note.md', uri: NOTE, isDirectory: false}]],
  ]);
  return {
    listChildren: async (tree: string, dir: string) => {
      if (tree !== GRANT) {
        throw new Error('foreign uri');
      }
      return dirs.get(dir) ?? [];
    },
    readFile: async (_tree: string, fileUri: string) => {
      const text = files.get(fileUri);
      if (text == null) {
        throw new Error('missing');
      }
      return text;
    },
    writeFile: async (_tree: string, fileUri: string, contents: string) => {
      files.set(fileUri, contents);
    },
    createFile: async (_t: string, dir: string, name: string) => {
      const uri = `${dir}/document/${name}`;
      files.set(uri, '');
      const kids = dirs.get(dir) ?? [];
      kids.push({name, uri, isDirectory: false});
      dirs.set(dir, kids);
      return {name, uri, isDirectory: false};
    },
    deleteEntry: async (_t: string, uri: string) => {
      files.delete(uri);
    },
  };
}

describe('G-FILE', () => {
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

  test('posix list/stat/read/write round-trip', async () => {
    const uri = `file://${POSIX}/a.txt`;
    await write({uri, text: 'hi', encoding: 'utf8'});
    await expect(read(uri)).resolves.toEqual({uri, encoding: 'utf8', text: 'hi'});
    await expect(stat(uri)).resolves.toMatchObject({uri, type: 'file', size: 2});
    expect((await list(`file://${POSIX}`)).map(e => e.name)).toEqual(['a.txt']);
  });

  test('SAF list/read/write round-trip when safTreeUri is set', async () => {
    expect((await list(GRANT)).map(e => e.name)).toEqual(['note.md']);
    await expect(read(NOTE)).resolves.toMatchObject({text: 'hello', encoding: 'utf8'});
    await write({uri: NOTE, text: 'saved', encoding: 'utf8'});
    await expect(read(NOTE)).resolves.toMatchObject({text: 'saved'});
  });

  test('mkdir returns a directory under posixRoot', async () => {
    const dir = await mkdir(`file://${POSIX}`, 'src');
    expect(dir).toEqual({
      uri: `file://${POSIX}/src`,
      name: 'src',
      type: 'directory',
    });
    expect((await list(`file://${POSIX}`)).map(e => e.name)).toContain('src');
  });

  test('mkdir outside posixRoot fails FOREIGN', async () => {
    await expect(mkdir('file:///etc', 'nope')).rejects.toMatchObject({code: 'FOREIGN'});
  });

  test('OVERSIZE and FOREIGN fail closed', async () => {
    const huge = 'x'.repeat(2 * 1024 * 1024 + 1);
    await expect(write({uri: `file://${POSIX}/big.txt`, text: huge, encoding: 'utf8'})).rejects.toMatchObject({
      code: 'OVERSIZE',
    });
    await expect(read('file:///etc/passwd')).rejects.toBeInstanceOf(FileError);
    await expect(read('file:///etc/passwd')).rejects.toMatchObject({code: 'FOREIGN'});
    await expect(read('content://other/tree/nope')).rejects.toMatchObject({code: 'FOREIGN'});
  });

  test('only the user settings file opens outside posixRoot, and an edit reaches the configuration', async () => {
    const posix = memoryPosix(POSIX);
    const settings = '/elsewhere/user/user-settings.json';
    await posix.write(settings, '{}');
    const fs = await posixConfigFs(
      {read: path => posix.read(path), write: (path, text) => posix.write(path, text)},
      [settings],
    );
    registerConfiguration({fs, userDataPath: '/elsewhere/user', posixRoot: ''});
    registerFiles({saf: fakeSaf(), posix});
    expect(getConfiguration('editor.fontSize')).toBe(14);

    const uri = `file://${settings}`;
    await write({uri, text: '{"editor":{"fontSize":20}}', encoding: 'utf8'});
    await expect(read(uri)).resolves.toMatchObject({text: '{"editor":{"fontSize":20}}'});
    expect(getConfiguration('editor.fontSize')).toBe(20);

    await expect(read('file:///elsewhere/user/storage.json')).rejects.toMatchObject({code: 'FOREIGN'});
  });
});
