/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {memoryPosix, registerFiles} from '../../core/files';
import {registerSearch} from '../../core/search';
import {registerWorkspace} from '../../core/workspace';
import {searchInText} from '../../ui/searchHits';
import {list, read, write} from '../files';
import {searchFiles} from '../search';
import {closeFolder, getWorkspaceIdentity, openFolder} from '../workspace';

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

function fakeSaf() {
  return {
    listChildren: async () => [],
    readFile: async () => {
      throw new Error('missing');
    },
    writeFile: async () => {},
    createFile: async (_t: string, _d: string, name: string) => ({
      name,
      uri: name,
      isDirectory: false,
    }),
    deleteEntry: async () => {},
  };
}

describe('G-SEARCH', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerFiles({saf: fakeSaf(), posix: memoryPosix(POSIX)});
    registerSearch();
    await openFolder(GRANT);
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('foo in a.txt matches searchInText line/preview plus nested dir', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    const aUri = `${root}/a.txt`;
    const nestedUri = `${root}/sub/b.txt`;
    await write({uri: aUri, text: 'a\nfoo bar\n', encoding: 'utf8'});
    await write({uri: nestedUri, text: 'foo nested\n', encoding: 'utf8'});

    const hits = await searchFiles({
      pattern: 'foo',
      isRegex: false,
      isCaseSensitive: false,
      maxResults: 200,
    });

    const aHit = hits.find(h => h.name === 'a.txt');
    expect(aHit).toMatchObject({uri: aUri, name: 'a.txt', line: 2, preview: 'foo bar'});
    const {text} = await read(aUri);
    const expected = searchInText(text, 'foo', {uri: aUri, name: 'a.txt'})[0];
    expect(aHit?.line).toBe(expected.line);
    expect(aHit?.preview).toBe(expected.preview);

    expect(hits.some(h => h.name === 'b.txt' && h.uri === nestedUri)).toBe(true);
    expect((await list(`${root}/sub`)).map(e => e.name)).toEqual(['b.txt']);
  });

  test('a binary or oversize file that native rejects is skipped, not a failed search', async () => {
    const memory = memoryPosix(POSIX);
    const nativeLike = {
      ...memory,
      read: async (abs: string) => {
        if (abs.includes('/.git/')) {
          throw Object.assign(new Error('non-utf8'), {code: 'BINARY'});
        }
        if (abs.endsWith('big.txt')) {
          throw Object.assign(new Error('file larger than 2 MiB'), {code: 'OVERSIZE'});
        }
        return memory.read(abs);
      },
    };
    registerFiles({saf: fakeSaf(), posix: nativeLike});
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/.git/objects/ab/cdef`, text: 'x', encoding: 'utf8'});
    await write({uri: `${root}/big.txt`, text: 'x', encoding: 'utf8'});
    await write({uri: `${root}/README.md`, text: '# workspace\n', encoding: 'utf8'});
    const hits = await searchFiles({pattern: 'workspace', isRegex: false, isCaseSensitive: false});
    expect(hits.map(h => h.name)).toEqual(['README.md']);
  });

  test('omitted maxResults defaults to 200', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    const body = Array.from({length: 201}, () => 'foo').join('\n');
    await write({uri: `${root}/many.txt`, text: body, encoding: 'utf8'});
    const hits = await searchFiles({
      pattern: 'foo',
      isRegex: false,
      isCaseSensitive: false,
    });
    expect(hits).toHaveLength(200);
  });

  test('maxResults 10001 clamps to 10000', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    const body = Array.from({length: 10001}, () => 'foo').join('\n');
    await write({uri: `${root}/many.txt`, text: body, encoding: 'utf8'});
    const hits = await searchFiles({
      pattern: 'foo',
      isRegex: false,
      isCaseSensitive: false,
      maxResults: 10001,
    });
    expect(hits).toHaveLength(10000);
  });

  test('whitespace pattern yields no hits', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/a.txt`, text: 'foo\n', encoding: 'utf8'});
    await expect(
      searchFiles({pattern: '  ', isRegex: false, isCaseSensitive: false, maxResults: 200}),
    ).resolves.toEqual([]);
  });

  test('case-sensitive pattern misses different casing', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/a.txt`, text: 'Foo bar\n', encoding: 'utf8'});
    const hits = await searchFiles({
      pattern: 'foo',
      isRegex: false,
      isCaseSensitive: true,
    });
    expect(hits).toEqual([]);
  });

  test('include filter limits to matching basenames', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/a.txt`, text: 'needle\n', encoding: 'utf8'});
    await write({uri: `${root}/b.ts`, text: 'needle\n', encoding: 'utf8'});
    const hits = await searchFiles({
      pattern: 'needle',
      isRegex: false,
      isCaseSensitive: false,
      include: '*.txt',
    });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.name).toBe('a.txt');
  });
});
