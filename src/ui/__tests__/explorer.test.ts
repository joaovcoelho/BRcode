/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerConfiguration} from '../../core/configuration';
import {FileError, memoryPosix, registerFiles} from '../../core/files';
import {registerWorkspace} from '../../core/workspace';
import {read} from '../../host/files';
import {closeFolder, getWorkspaceIdentity, openFolder} from '../../host/workspace';
import {
  EXPLORER_HEADER,
  editorTab,
  explorerRootUri,
  formatFileError,
  listExplorerRoot,
  sameEntries,
} from '../explorer';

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
    writeFile: async () => {},
    createFile: async (_t: string, dir: string, name: string) => ({
      name,
      uri: `${dir}/${name}`,
      isDirectory: false,
    }),
    deleteEntry: async () => {},
  };
}

describe('explorer C-FILE', () => {
  beforeEach(async () => {
    await closeFolder();
    disposeServices();
    bootServices();
    registerWorkspace();
    registerConfiguration();
    registerFiles({saf: fakeSaf(), posix: memoryPosix(POSIX)});
  });

  afterEach(async () => {
    await closeFolder();
    disposeServices();
  });

  test('lists FileEntryDTO root after mocked openFolder; tab id === uri', async () => {
    const identity = await openFolder(GRANT);
    expect(identity.folders[0].uri).toBe('brcode-saf:/Proj');
    expect(explorerRootUri(identity)).toBe(identity.safTreeUri);
    const entries = await listExplorerRoot();
    expect(entries).toEqual([{uri: NOTE, name: 'note.md', type: 'file'}]);
    await expect(read(entries[0].uri)).resolves.toEqual({
      uri: NOTE,
      encoding: 'utf8',
      text: 'hello',
    });
    const tab = editorTab(entries[0]);
    expect(tab.uri).toBe(entries[0].uri);
    expect(tab.uri).toBe(NOTE);
  });

  test('close tab does not close workspace', async () => {
    await openFolder(GRANT);
    const identity = getWorkspaceIdentity();
    const tabs = [editorTab({uri: NOTE, name: 'note.md'})];
    const remaining = tabs.filter(t => t.uri !== NOTE);
    expect(remaining).toEqual([]);
    expect(getWorkspaceIdentity()).toEqual(identity);
    expect((await listExplorerRoot()).map(e => e.uri)).toEqual([NOTE]);
  });

  test('PERM / FOREIGN / NOT_FOUND are shown, not thrown as unknown', async () => {
    expect(formatFileError(new FileError('PERM', 'no workspace'))).toBe('PERM: no workspace');
    expect(formatFileError(new FileError('FOREIGN', 'outside', 'file:///etc'))).toBe(
      'FOREIGN: outside',
    );
    expect(formatFileError(new FileError('NOT_FOUND', 'missing', NOTE))).toBe('NOT_FOUND: missing');
    await expect(listExplorerRoot()).rejects.toMatchObject({code: 'PERM'});
    await openFolder(GRANT);
    await expect(listExplorerRoot()).resolves.toHaveLength(1);
  });

  test('explorer header actions are on the tree, not the overflow menu', () => {
    expect(EXPLORER_HEADER).toEqual({
      newFile: 'explorer-new-file',
      newFolder: 'explorer-new-folder',
      collapse: 'explorer-collapse',
      refresh: 'explorer-refresh',
    });
  });
});

test('sameEntries: a new listing with the same rows is the same, any other change is not', () => {
  const a = {uri: 'd/a', name: 'a', type: 'file' as const};
  const b = {uri: 'd/b', name: 'b', type: 'file' as const};
  expect(sameEntries([a, b], [{...a}, {...b}])).toBe(true);
  expect(sameEntries([], [])).toBe(true);
  expect(sameEntries(undefined, [])).toBe(false);
  expect(sameEntries([a], [a, b])).toBe(false);
  expect(sameEntries([a, b], [b, a])).toBe(false);
  expect(sameEntries([a], [{...a, type: 'directory'}])).toBe(false);
});
