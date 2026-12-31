/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Replace through the real save path (saveActive) and the real mirror, on byte stores.

import {bootServices, disposeServices} from '../../core';
import {registerFiles, type SafFs} from '../../core/files';
import {textStamp} from '../../core/searchTypes';
import {registerWorkingCopy} from '../../core/workingCopy';
import {setEditorBridge, type EditorBridge} from '../../services/editorBridge';
import {useEditorTabs} from '../../ui/useEditorTabs';
import {registerWorkspace} from '../../core/workspace';
import {registerMirror, syncWorkspace} from '../mirror';
import {lastReplace, leftByUndo, nativeReplaceIo, replaceFiles, undoReplace, type ReplaceTarget} from '../replace';
import {closeFolder, getWorkspaceIdentity, openFolder} from '../workspace';
import {enc, memoryMirror} from './fixtures/memoryMirror';

const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const POSIX = '/data/user/0/com.brcode.app/files';

const mockBackups = new Map<string, string>();
jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    workspacePosixRoot: jest.fn(() => '/data/user/0/com.brcode.app/files'),
    posixReadText: async (path: string) => mockBackups.get(path) ?? null,
    posixWriteTextAtomic: async (path: string, text: string) => void mockBackups.set(path, text),
    mirrorRemove: async (root: string, rel: string) => void mockBackups.delete(`${root}/${rel}`),
  },
}));
jest.mock('../editors', () => ({publishDirty: jest.fn(), publishSaved: jest.fn()}));
jest.mock('../hotExit', () => ({baseStat: async () => null, flushHotExit: jest.fn(), scheduleHotExit: jest.fn()}));

const NAME = 'note.ts';
const OLD = '\uFEFFuseTheme();\r\nlast useTheme';
const NEW = '\uFEFFuseColors();\r\nlast useColors';
let mem: ReturnType<typeof memoryMirror>;

const relOf = (uri: string) => decodeURIComponent(uri.split('/document/')[1] ?? '').replace('primary:Proj/', '');
const saf = (): SafFs => ({
  listChildren: async () => [],
  readFile: async (_tree, uri) => {
    const text = mem.text(GRANT, relOf(uri));
    if (text === undefined) {
      throw new Error('ENOENT');
    }
    return text;
  },
  writeFile: async (_tree, uri, text) => mem.put(GRANT, relOf(uri), text),
  createFile: async () => {
    throw new Error('not used');
  },
  deleteEntry: async () => {},
});

const edit = (line: number, column: number) => ({
  match: {line, column, endLine: line, endColumn: column + 8, before: '', inside: 'useTheme', after: '', context: 'useTheme', contextStart: 0, contextEnd: 8},
  text: 'useColors',
});
const target = (): ReplaceTarget => ({path: NAME, stamp: textStamp(OLD), edits: [edit(1, 1), edit(2, 6)]});
const sides = () => [mem.bytes(POSIX, NAME), mem.bytes(GRANT, NAME)];
const both = (text: string) => [enc(text), enc(text)];

beforeEach(async () => {
  await closeFolder();
  disposeServices();
  bootServices();
  registerWorkspace();
  mockBackups.clear();
  mem = memoryMirror();
  mem.root(GRANT);
  mem.root(POSIX);
  registerMirror(mem.fs);
  registerFiles({saf: saf(), posix: mem.posix});
  registerWorkingCopy();
  await openFolder(GRANT);
  mem.put(GRANT, NAME, OLD);
  await syncWorkspace();
  expect(getWorkspaceIdentity()?.policy).toBe('mirror');
});

afterEach(async () => {
  await closeFolder();
  disposeServices();
});

test('the replace and its Undo reach the app copy and the user folder byte for byte', async () => {
  expect(await replaceFiles(nativeReplaceIo(), [target()])).toMatchObject({files: 1, failed: []});
  expect(sides()).toEqual(both(NEW));
  expect([...mockBackups.keys()].every(path => path.startsWith(`${POSIX}.replace/`))).toBe(true);
  expect(await undoReplace(nativeReplaceIo())).toMatchObject({restored: 1, failed: []});
  expect(sides()).toEqual(both(OLD));
});

test('a file another app changed in the user folder is left as it is', async () => {
  mem.put(GRANT, NAME, 'useTheme from another app');
  const result = await replaceFiles(nativeReplaceIo(), [target()]);
  expect(result.failed).toEqual([{path: NAME, reason: 'changed'}]);
  expect(mem.text(GRANT, NAME)).toBe('useTheme from another app');
  expect(sides()[0]).toEqual(enc(OLD));
});

test('a write cut in the user folder is completed before the next sync, with no conflict file', async () => {
  await replaceFiles(nativeReplaceIo(), [target()]);
  const index = `${POSIX}.replace/index.json`;
  mockBackups.set(index, mockBackups.get(index)!.replace('"open":false', '"open":true'));
  mem.put(GRANT, NAME, NEW.slice(0, 9));

  const report = await syncWorkspace();

  expect(report.conflicts).toEqual([]);
  expect(sides()).toEqual(both(NEW));
});

// Three blocks. The app dies at a chosen call: nothing after it happens, and a copy cut there leaves half
// a file in the user's folder. The next start syncs, then Undo gives every file back.
test.each([
  ['the manifest of the first block is written', 'writeTextAtomic', 1],
  ['the second block writes its first file to the folder', 'copy', 51],
  ['a file in the middle of the second block is copied', 'copy', 77],
  ['the last manifest is written', 'writeTextAtomic', 3],
])('killed as %s: old or new everywhere, no conflict file, Undo restores all', async (_when, method, nth) => {
  const paths = Array.from({length: 120}, (_, i) => `d${i % 7}/f${i}.ts`);
  paths.forEach(path => mem.put(GRANT, path, OLD));
  await syncWorkspace();
  let seen = 0;
  let dead = false;
  const fs = Object.fromEntries(
    Object.entries(mem.fs).map(([name, fn]) => [
      name,
      async (...args: string[]) => {
        if (name === method && ++seen === nth && !dead) {
          dead = true;
          if (name === 'copy') {
            mem.put(args[2], args[3], NEW.slice(0, 9));
          }
        }
        if (dead) {
          throw new Error('killed');
        }
        return (fn as (...a: string[]) => unknown)(...args);
      },
    ]),
  ) as unknown as typeof mem.fs;
  registerMirror(fs);
  await replaceFiles(nativeReplaceIo(), paths.map(path => ({...target(), path}))).catch(() => {});
  expect(dead).toBe(true);
  // Whatever ran after the death in this process never reached the record.
  const index = `${POSIX}.replace/index.json`;
  mockBackups.set(index, mockBackups.get(index)!.replace('"open":false', '"open":true'));

  registerMirror(mem.fs);
  const report = await syncWorkspace();

  expect(report.conflicts).toEqual([]);
  for (const path of paths) {
    expect([OLD, NEW]).toContain(mem.text(POSIX, path));
    expect(mem.text(GRANT, path)).toBe(mem.text(POSIX, path));
  }
  expect((await undoReplace(nativeReplaceIo())).failed).toEqual([]);
  for (const path of paths) {
    expect([mem.text(POSIX, path), mem.text(GRANT, path)]).toEqual([OLD, OLD]);
  }
});

const URI = `${GRANT}/document/primary%3AProj%2Fnote.ts`;
const lf = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

/** The editor page showing note.ts: what was typed reaches the tab store only when the page sends it. */
function editor(text = OLD) {
  const page = {model: text, unsent: false};
  const send = () => {
    if (page.unsent) {
      page.unsent = false;
      useEditorTabs.getState().setText(URI, page.model);
    }
  };
  useEditorTabs.getState().reset();
  useEditorTabs.getState().open({uri: URI, name: NAME});
  setEditorBridge({
    flush: async () => send(),
    replaced: async ({from, to, saved}) => {
      if (lf(page.model) !== lf(from)) {
        send();
        return false;
      }
      page.model = to;
      page.unsent = !saved;
      return true;
    },
  } as Partial<EditorBridge> as EditorBridge);
  return {
    page,
    type: (typed: string, sent = false) => {
      page.model = typed;
      page.unsent = true;
      if (sent) {
        send();
      }
    },
    tab: () => ({text: useEditorTabs.getState().dirty[URI]?.text, stale: !!useEditorTabs.getState().stale[URI]}),
  };
}

/** Runs `typing` while the user's folder is being written, after the file was checked. */
function whileSaving(typing: () => void) {
  registerMirror({
    ...mem.fs,
    copy: async (...args) => {
      typing();
      return mem.fs.copy(...args);
    },
  });
}

test.each([true, false])('typed while the replace writes (text already sent: %s): the tab keeps it, the file is replaced', async sent => {
  const {page, type, tab} = editor();
  whileSaving(() => type('typed meanwhile', sent));

  const result = await replaceFiles(nativeReplaceIo(), [target()]);

  expect(result).toMatchObject({files: 1, newer: [NAME]});
  expect(sides()).toEqual(both(NEW));
  expect(page.model).toBe('typed meanwhile');
  expect(tab()).toEqual({text: 'typed meanwhile', stale: true});
});

test('typed just before, still waiting to be sent: the file is not written', async () => {
  const {type, tab} = editor();
  type('typed just now');

  const result = await replaceFiles(nativeReplaceIo(), [target()]);

  expect(result.failed).toEqual([{path: NAME, reason: 'changed'}]);
  expect(sides()).toEqual(both(OLD));
  expect(tab().text).toBe('typed just now');
});

test.each([true, false])('typed while Undo writes (text already sent: %s): the tab keeps it, the file is restored', async sent => {
  const {page, type, tab} = editor();
  await replaceFiles(nativeReplaceIo(), [target()]);
  expect(page.model).toBe(NEW);
  whileSaving(() => type('typed during undo', sent));

  const result = await undoReplace(nativeReplaceIo());

  expect(result).toMatchObject({restored: 1, newer: [NAME]});
  expect(sides()).toEqual(both(OLD));
  expect(page.model).toBe('typed during undo');
  expect(tab()).toEqual({text: 'typed during undo', stale: true});
});

test('typed just before Undo, still waiting to be sent: that file is left', async () => {
  const {type, tab} = editor();
  await replaceFiles(nativeReplaceIo(), [target()]);
  type('typed just now');

  const result = await undoReplace(nativeReplaceIo());

  expect(result.failed).toEqual([{path: NAME, reason: 'changed'}]);
  expect(sides()).toEqual(both(NEW));
  expect(tab().text).toBe('typed just now');
});

test('the old text of a file Undo left stays after a restart, and a second Undo leaves the restored ones alone', async () => {
  useEditorTabs.getState().reset();
  mem.put(GRANT, 'other.ts', OLD);
  await syncWorkspace();
  await replaceFiles(nativeReplaceIo(), [target(), {...target(), path: 'other.ts'}]);
  mem.put(GRANT, NAME, 'edited later');
  mem.put(POSIX, NAME, 'edited later');

  expect((await undoReplace(nativeReplaceIo())).restored).toBe(1);

  expect(await leftByUndo(nativeReplaceIo())).toEqual([{path: NAME, text: OLD}]);
  expect(await lastReplace(nativeReplaceIo())).toBeUndefined();
  mem.put(GRANT, 'other.ts', NEW);
  mem.put(POSIX, 'other.ts', NEW);
  await undoReplace(nativeReplaceIo());
  expect(mem.text(POSIX, 'other.ts')).toBe(NEW);
  expect(await leftByUndo(nativeReplaceIo())).toEqual([{path: NAME, text: OLD}]);
});
