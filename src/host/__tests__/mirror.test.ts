/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {FileError, memoryPosix, registerFiles} from '../../core/files';
import {registerWorkspace} from '../../core/workspace';
import {closeFolder, openFolder} from '../workspace';
import {list, read, write} from '../files';
import {getMirrorStatus, markMirrorDirty, syncFromSaf, syncToSaf} from '../mirror';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = '/data/user/0/com.brcode.app/files';
const NOTE = `${GRANT}/document/primary%3AProj%2Fnote.md`;

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
  },
}));

function fakeSaf() {
  const files = new Map<string, string>([[NOTE, 'from-saf']]);
  const dirs = new Map<string, Array<{name: string; uri: string; isDirectory: boolean}>>([
    [GRANT, [{name: 'note.md', uri: NOTE, isDirectory: false}]],
  ]);
  return {
    listChildren: async (_tree: string, dir: string) => dirs.get(dir) ?? [],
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
      for (const [dir, kids] of dirs) {
        dirs.set(
          dir,
          kids.filter(k => k.uri !== uri),
        );
      }
    },
  };
}

describe('G-MIRROR', () => {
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

  test('syncFromSaf then syncToSaf listings agree', async () => {
    await syncFromSaf();
    const posix = (await list(`file://${POSIX}`)).map(e => e.name).sort();
    const saf = (await list(GRANT)).map(e => e.name).sort();
    expect(posix).toEqual(saf);
    expect(posix).toEqual(['note.md']);
    await expect(read(`file://${POSIX}/note.md`)).resolves.toMatchObject({text: 'from-saf'});

    await write({uri: `file://${POSIX}/note.md`, text: 'edited', encoding: 'utf8'});
    markMirrorDirty();
    expect(getMirrorStatus()).toMatchObject({
      policy: 'mirror',
      posixRoot: `file://${POSIX}`,
      safTreeUri: GRANT,
      dirty: true,
    });
    await syncToSaf();
    expect(getMirrorStatus().dirty).toBe(false);
    await expect(read(NOTE)).resolves.toMatchObject({text: 'edited'});
    expect((await list(GRANT)).map(e => e.name)).toEqual(
      (await list(`file://${POSIX}`)).map(e => e.name),
    );
  });

  test('FOREIGN fails closed and does not mutate trees', async () => {
    await syncFromSaf();
    const before = (await list(GRANT)).map(e => e.name);
    await expect(write({uri: 'file:///etc/passwd', text: 'x', encoding: 'utf8'})).rejects.toBeInstanceOf(
      FileError,
    );
    expect((await list(GRANT)).map(e => e.name)).toEqual(before);
  });
});
