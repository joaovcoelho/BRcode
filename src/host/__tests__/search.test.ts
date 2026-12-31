/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices, getServices} from '../../core';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {IExtHostService, registerExtHost} from '../../core/extHost';
import {IFileService, memoryPosix, registerFiles} from '../../core/files';
import {registerSearch, searchExcludeGlobs} from '../../core/search';
import {registerWorkspace} from '../../core/workspace';
import type {FileMatches, TextSearchRequest} from '../../core/searchTypes';
import {updateConfiguration} from '../configuration';
import {list, write} from '../files';
import {onTextSearchMessage, startTextSearch} from '../search';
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

/** No extension host runs here, so the in-app scan answers. */
async function search(pattern: string, patch: Partial<TextSearchRequest> = {}) {
  const found: FileMatches[] = [];
  const request = {pattern, isRegExp: false, isCaseSensitive: false, isWordMatch: false, excludes: searchExcludeGlobs(), includes: [], useIgnoreFiles: true, useGlobalIgnoreFiles: false, useParentIgnoreFiles: false, followSymlinks: true, dirty: [], ...patch};
  const run = startTextSearch(request, files => found.push(...files));
  return {...(await run.done), ripgrep: run.ripgrep, found};
}

const matched = (files: FileMatches[]) => files.flatMap(f => f.matches.map(m => `${f.path}:${m.line}:${m.column} ${m.inside}`)).sort();

describe('G-SEARCH', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerFiles({saf: fakeSaf(), posix: memoryPosix(POSIX)});
    registerConfiguration({fs: memoryFs(), userDataPath: '/data/user', posixRoot: ''});
    registerSearch();
    registerExtHost();
    await openFolder(GRANT);
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('matches carry line, column and the row text, in nested folders too', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/a.txt`, text: 'a\n  foo bar foo\r\n', encoding: 'utf8'});
    await write({uri: `${root}/sub/b.txt`, text: 'foo nested\n', encoding: 'utf8'});

    const {found, ripgrep, limitHit} = await search('foo');

    expect(ripgrep).toBe(false);
    expect(limitHit).toBe(false);
    expect(matched(found)).toEqual(['a.txt:2:11 foo', 'a.txt:2:3 foo', 'sub/b.txt:1:1 foo']);
    expect(found.find(f => f.path === 'a.txt')?.matches[0]).toEqual({line: 2, column: 3, endLine: 2, endColumn: 6, before: '', inside: 'foo', after: ' bar foo', context: '  foo bar foo', contextStart: 2, contextEnd: 5});
    expect((await list(`${root}/sub`)).map(e => e.name)).toEqual(['b.txt']);
  });

  test('whole word, case and regular expression', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/a.txt`, text: 'useTheme\nuseThemeColor\nUSETHEME\n', encoding: 'utf8'});
    const lines = async (pattern: string, patch: Partial<TextSearchRequest> = {}) => (await search(pattern, patch)).found.flatMap(f => f.matches.map(m => m.line));

    expect(await lines('useTheme')).toEqual([1, 2, 3]);
    expect(await lines('useTheme', {isWordMatch: true})).toEqual([1, 3]);
    expect(await lines('useTheme', {isWordMatch: true, isCaseSensitive: true})).toEqual([1]);
    expect(await lines('use(Theme|Color)\\b', {isRegExp: true})).toEqual([1, 3]);
    expect((await search('(', {isRegExp: true})).error).toBeTruthy();
  });

  test('unsaved text of a tab is searched instead of its file', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/a.txt`, text: 'old needle\n', encoding: 'utf8'});
    const {found} = await search('needle', {dirty: [{path: 'a.txt', text: 'x\nnew needle\n'}]});
    expect(matched(found)).toEqual(['a.txt:2:5 needle']);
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
    expect((await search('workspace')).found.map(f => f.path)).toEqual(['README.md']);
  });

  test('the results stop at maxResults and say so', async () => {
    const root = getWorkspaceIdentity()?.posixRoot as string;
    await write({uri: `${root}/many.txt`, text: 'foo foo\nfoo foo\n', encoding: 'utf8'});
    const {found, limitHit} = await search('foo', {maxResults: 3});
    expect(matched(found)).toHaveLength(3);
    expect(limitHit).toBe(true);
  });

  test('with the extension host ready the search goes to the sidecar; cancel and a lost host end it', async () => {
    const host = getServices().get(IExtHostService);
    const status = jest.spyOn(host, 'getStatus').mockReturnValue({state: 'ready', protocol: 'vscode-ext-host'});
    const sent = jest.spyOn(host, 'sendEditorEvent').mockImplementation(() => {});
    let change!: Parameters<typeof host.onStatus>[0];
    jest.spyOn(host, 'onStatus').mockImplementation(fn => {
      change = fn;
      return () => {};
    });
    const request = {pattern: 'x'} as TextSearchRequest;
    const found: FileMatches[] = [];

    const run = startTextSearch(request, files => found.push(...files));
    const {id} = sent.mock.calls[0][0] as unknown as {id: number};
    expect(sent).toHaveBeenLastCalledWith({type: 'textSearch', id, query: request});
    onTextSearchMessage({type: 'textSearchResults', id, files: [{path: 'a', matches: []}]});
    onTextSearchMessage({type: 'textSearchDone', id, limitHit: true});
    await expect(run.done).resolves.toEqual({limitHit: true});
    expect(run.ripgrep).toBe(true);
    expect(found).toHaveLength(1);

    const cancelled = startTextSearch(request, files => found.push(...files));
    cancelled.cancel();
    const second = id + 1;
    expect(sent).toHaveBeenLastCalledWith({type: 'textSearchCancel', id: second});
    onTextSearchMessage({type: 'textSearchResults', id: second, files: [{path: 'late', matches: []}]});
    expect(found).toHaveLength(1);

    const lost = startTextSearch(request, () => {});
    change({state: 'crashed', protocol: 'vscode-ext-host'});
    await expect(lost.done).resolves.toEqual({limitHit: false, lost: true});
    status.mockRestore();
  });

  test('while the host starts the scan answers and says when to ask again; a failed host does not', async () => {
    const host = getServices().get(IExtHostService);
    const status = jest.spyOn(host, 'getStatus').mockReturnValue({state: 'starting', protocol: 'vscode-ext-host'});
    let change!: Parameters<typeof host.onStatus>[0];
    jest.spyOn(host, 'onStatus').mockImplementation(fn => {
      change = fn;
      return () => {};
    });
    const request = {pattern: 'x', excludes: [], includes: [], dirty: []} as unknown as TextSearchRequest;

    const run = startTextSearch(request, () => {});
    expect(run).toMatchObject({ripgrep: false, failed: false});
    change({state: 'ready', protocol: 'vscode-ext-host'});
    await expect(run.ready).resolves.toBeUndefined();
    await run.done;

    status.mockReturnValue({state: 'crashed', protocol: 'vscode-ext-host'});
    const failed = startTextSearch(request, () => {});
    expect(failed).toMatchObject({failed: true, ready: undefined});
    await failed.done;
    status.mockRestore();
  });

  describe('excludes', () => {
    let reads: jest.SpyInstance;
    let root: string;
    beforeEach(async () => {
      root = getWorkspaceIdentity()?.posixRoot as string;
      for (const name of ['README.md', '.git/config', 'node_modules/pkg.js', 'dist/bundle.js']) {
        await write({uri: `${root}/${name}`, text: 'needle\n', encoding: 'utf8'});
      }
      reads = jest.spyOn(getServices().get(IFileService), 'read');
    });

    const hitPaths = async () => (await search('needle')).found.map(f => f.path).sort();
    const readPaths = () => reads.mock.calls.map(([uri]) => (uri as string).slice(root.length + 1));

    test('defaults skip .git and node_modules without reading them', async () => {
      expect(await hitPaths()).toEqual(['README.md', 'dist/bundle.js']);
      expect(readPaths().sort()).toEqual(['README.md', 'dist/bundle.js']);
    });

    test('ripgrep gets the same exclusions as globs', async () => {
      await updateConfiguration('search.exclude', {dist: true}, 'user');
      expect(searchExcludeGlobs()).toEqual(expect.arrayContaining(['**/.git', '**/node_modules', 'dist']));
    });

    test('files.exclude set to false brings .git back', async () => {
      await updateConfiguration('files.exclude', {'**/.git': false}, 'user');
      expect(await hitPaths()).toEqual(['.git/config', 'README.md', 'dist/bundle.js']);
    });

    test('search.exclude hides dist and keeps the other defaults', async () => {
      await updateConfiguration('search.exclude', {dist: true}, 'user');
      expect(await hitPaths()).toEqual(['README.md']);
      expect(readPaths()).toEqual(['README.md']);
    });
  });
});
