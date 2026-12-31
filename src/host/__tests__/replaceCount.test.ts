/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// How often a Replace All and its Undo of many files cross into native code, on byte stores.

import {bootServices, disposeServices} from '../../core';
import {registerFiles, type SafFs} from '../../core/files';
import {textStamp} from '../../core/searchTypes';
import {registerWorkingCopy} from '../../core/workingCopy';
import {registerWorkspace} from '../../core/workspace';
import {registerMirror, syncWorkspace} from '../mirror';
import {nativeReplaceIo, replaceFiles, undoReplace, type ReplaceTarget} from '../replace';
import {closeFolder, openFolder} from '../workspace';
import {memoryMirror} from './fixtures/memoryMirror';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = '/data/user/0/com.brcode.app/files';
const FILES = 500;

const mockCalls = new Map<string, number>();
const mockCount = (name: string) => void mockCalls.set(name, (mockCalls.get(name) ?? 0) + 1);
const mockBackups = new Map<string, string>();
jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    posixReadText: async (path: string) => (mockCount('journal read'), mockBackups.get(path) ?? null),
    posixWriteTextAtomic: async (path: string, text: string) => (mockCount('journal write'), void mockBackups.set(path, text)),
    mirrorRemove: async (root: string, rel: string) => (mockCount('journal remove'), void mockBackups.delete(`${root}/${rel}`)),
  },
}));
jest.mock('../editors', () => ({publishDirty: jest.fn(), publishSaved: jest.fn()}));

function counted<T extends object>(prefix: string, target: T): T {
  return Object.fromEntries(
    Object.entries(target).map(([name, fn]) => [name, (...args: unknown[]) => (mockCount(`${prefix} ${name}`), (fn as (...a: unknown[]) => unknown)(...args))]),
  ) as T;
}

test(`native calls of a Replace All and an Undo of ${FILES} files`, async () => {
  await closeFolder();
  disposeServices();
  bootServices();
  registerWorkspace();
  const mem = memoryMirror();
  mem.root(GRANT);
  mem.root(POSIX);
  const relOf = (uri: string) => decodeURIComponent(uri.split('/document/')[1] ?? '').replace('primary:Proj/', '');
  const saf = {
    listChildren: async () => [],
    readFile: async (_tree: string, uri: string) => mem.text(GRANT, relOf(uri))!,
    writeFile: async (_tree: string, uri: string, text: string) => mem.put(GRANT, relOf(uri), text),
    createFile: async () => ({name: '', uri: '', isDirectory: false}),
    deleteEntry: async () => {},
  } as SafFs;
  registerMirror(counted('mirror', mem.fs));
  registerFiles({saf: counted('folder', saf), posix: counted('copy', mem.posix)});
  registerWorkingCopy();
  await openFolder(GRANT);
  const paths = Array.from({length: FILES}, (_, i) => `d${i % 100}/f${i}.txt`);
  paths.forEach(path => mem.put(GRANT, path, 'one needle\n'));
  await syncWorkspace();
  const targets: ReplaceTarget[] = paths.map(path => ({
    path,
    stamp: textStamp('one needle\n'),
    edits: [{match: {line: 1, column: 5, endLine: 1, endColumn: 11, before: '', inside: 'needle', after: '', context: 'one needle', contextStart: 4, contextEnd: 10}, text: 'pin'}],
  }));
  const report = (what: string) => {
    const lines = [...mockCalls].filter(([name]) => name !== 'copy exists').sort().map(([name, n]) => `${name}: ${n}`);
    process.stdout.write(`${what} (${lines.reduce((sum, l) => sum + Number(l.split(': ')[1]), 0)})\n${lines.join('\n')}\n`);
    mockCalls.clear();
  };

  mockCalls.clear();
  expect(await replaceFiles(nativeReplaceIo(), targets)).toMatchObject({files: FILES, failed: []});
  // One manifest read and write for each block of 50, and no full read of a file in the user's folder.
  expect([mockCalls.get('mirror readText'), mockCalls.get('mirror writeTextAtomic'), mockCalls.get('folder readFile')]).toEqual([FILES / 50, FILES / 50, undefined]);
  report('REPLACE');
  expect(mem.text(GRANT, paths[499])).toBe('one pin\n');
  expect(await undoReplace(nativeReplaceIo())).toMatchObject({restored: FILES, failed: []});
  expect([mockCalls.get('mirror readText'), mockCalls.get('mirror writeTextAtomic'), mockCalls.get('folder readFile')]).toEqual([FILES / 50, FILES / 50, undefined]);
  report('UNDO');
  expect(mem.text(GRANT, paths[499])).toBe('one needle\n');
  expect(mem.text(POSIX, paths[0])).toBe('one needle\n');
}, 60000);
