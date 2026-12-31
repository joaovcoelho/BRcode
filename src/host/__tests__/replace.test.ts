/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {FileError} from '../../core/files';
import {textStamp, type TextMatch} from '../../core/searchTypes';
import {lastReplace, repairReplace, replaceFiles, undoReplace, type BlockIo, type ReplaceIo, type ReplaceTarget} from '../replace';
import {records} from '../replaceJournal';
import {applyReplacements, replacer, type ReplaceQuery} from '../replaceText';

jest.mock('../../../specs/NativeBRCoreFS', () => ({__esModule: true, default: {}}));
jest.mock('../editors', () => ({publishDirty: jest.fn(), publishSaved: jest.fn()}));
jest.mock('../workingCopy', () => ({saveActive: jest.fn()}));
jest.mock('../hotExit', () => ({baseStat: jest.fn(), flushHotExit: jest.fn(), scheduleHotExit: jest.fn()}));

/** The matches of a text as an engine reports them. */
function matchesOf(text: string, pattern: string, {isRegExp = false, isCaseSensitive = false} = {}): TextMatch[] {
  const regex = new RegExp(isRegExp ? pattern : pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), isCaseSensitive ? 'g' : 'gi');
  return text
    .replace(/^\uFEFF/, '')
    .split('\n')
    .flatMap((raw, i) => {
      const line = raw.replace(/\r$/, '');
      return [...line.matchAll(regex)].map(m => ({
        line: i + 1,
        column: m.index + 1,
        endLine: i + 1,
        endColumn: m.index + m[0].length + 1,
        before: line.slice(0, m.index),
        inside: m[0],
        after: line.slice(m.index + m[0].length),
        context: line,
        contextStart: m.index,
        contextEnd: m.index + m[0].length,
      }));
    });
}

const QUERY: ReplaceQuery = {pattern: 'useTheme', isRegExp: false, isCaseSensitive: false, isWordMatch: false};

/** The phone: the app's copy, the user's folder, the tabs and the backups. It outlives a killed app. */
type Phone = {disk: Map<string, string>; folder: Map<string, string>; tabs: Map<string, string | null>; journal: Map<string, string>};

function phone(files: Record<string, string>, tabs: Record<string, string | null> = {}): Phone {
  return {disk: new Map(Object.entries(files)), folder: new Map(Object.entries(files)), tabs: new Map(Object.entries(tabs)), journal: new Map()};
}

class Killed extends Error {}

/** `killAt`: the app dies at that step, and nothing after it happens. A write cut there leaves half of the user's file. */
function app(p: Phone, {killAt = Infinity, failSave = [] as string[], tear = false} = {}) {
  let steps = 0;
  let dead = false;
  const step = () => {
    if (dead || ++steps >= killAt) {
      dead = true;
      throw new Killed('killed');
    }
  };
  const get = (map: Map<string, string>, path: string) => {
    const text = map.get(path);
    if (text === undefined) {
      throw new FileError('NOT_FOUND', 'not found', path);
    }
    return text;
  };
  /** The app's copy is replaced in one rename; the user's folder is written in place. */
  const put = (path: string, text: string) => {
    step();
    p.disk.set(path, text);
    try {
      step();
    } catch (err) {
      if (tear) {
        p.folder.set(path, text.slice(0, text.length >> 1));
      }
      throw err;
    }
    p.folder.set(path, text);
  };
  const io: ReplaceIo & BlockIo = {
    block: job => job(io),
    read: async path => (step(), get(p.disk, path)),
    folder: async path => (step(), get(p.folder, path)),
    save: async (path, text) => {
      if (failSave.includes(path)) {
        step();
        p.disk.set(path, text);
        throw new Error('the folder refused the write');
      }
      put(path, text);
      return {};
    },
    force: async (path, text) => put(path, text),
    tab: path => ({text: p.tabs.get(path) ?? null, stale: false}),
    flush: async () => {},
    settle: async (path, _from, to, unsaved) => {
      step();
      p.tabs.set(path, unsaved ? to : null);
      return true;
    },
    journal: {
      read: async name => (step(), p.journal.get(name) ?? null),
      write: async (name, text) => (step(), void p.journal.set(name, text)),
      remove: async name => (step(), void p.journal.delete(name)),
    },
  };
  return {io, steps: () => steps};
}

/** What the Search page hands over: the matches and the stamps of what was searched. */
function targets(p: Phone, paths: string[], replaceText = 'useColors', query = QUERY, preserveCase = false): ReplaceTarget[] {
  const rep = replacer(query, replaceText, preserveCase);
  return paths.map(path => {
    const tab = p.tabs.get(path) ?? null;
    const disk = p.disk.get(path)!;
    const text = tab ?? disk;
    return {
      path,
      stamp: textStamp(text),
      disk: tab === null ? undefined : textStamp(disk),
      edits: matchesOf(text, query.pattern, query).map(match => ({match, text: rep(match)})),
    };
  });
}

const FILES = {
  'crlf.ts': 'const a = useTheme();\r\nuseTheme();\r\n',
  'bom.ts': '\uFEFFuseTheme\n',
  'no-newline.ts': 'x\nuseTheme',
  'mixed.ts': 'useTheme\r\nuseTheme\nuseTheme\r\n',
  'draft.ts': 'useTheme saved\n',
};
const PATHS = Object.keys(FILES);
const TAB = 'useTheme saved\n// draft useTheme\n';
const after = (text: string) => text.replace(/useTheme/g, 'useColors');
const NEW: Record<string, string> = {...Object.fromEntries(Object.entries(FILES).map(([k, v]) => [k, after(v)])), 'draft.ts': after(TAB)};
const contents = (map: Map<string, string>) => Object.fromEntries(map);

test('replace saves every file, unsaved edits included, and Undo gives back the same bytes and the tab', async () => {
  const p = phone(FILES, {'draft.ts': TAB});
  const {io} = app(p);
  const result = await replaceFiles(io, targets(p, PATHS));

  expect(result).toMatchObject({files: 5, occurrences: 9, failed: []});
  expect(contents(p.disk)).toEqual(NEW);
  expect(contents(p.folder)).toEqual(NEW);
  expect(p.tabs.get('draft.ts')).toBeNull();
  expect(await lastReplace(io)).toEqual({occurrences: 9, files: 5});

  expect(await undoReplace(io)).toEqual({restored: 5, newer: [], failed: [], old: []});
  expect(contents(p.disk)).toEqual(FILES);
  expect(contents(p.folder)).toEqual(FILES);
  expect(p.tabs.get('draft.ts')).toBe(TAB);
  expect(await lastReplace(io)).toBeUndefined();
  expect([...p.journal.keys()]).toEqual(['index.json']);
});

test('the backups are written before the first file changes', async () => {
  const p = phone(FILES, {'draft.ts': TAB});
  const {io} = app(p);
  const save = io.save;
  let backups: string[] = [];
  io.save = async (path, text) => {
    backups = backups.length ? backups : [...p.journal.keys()];
    return save(path, text);
  };
  await replaceFiles(io, targets(p, PATHS));
  // One block of five files and the index.
  expect(backups).toHaveLength(2);
});

test.each([false, true])('killed at any step (write cut in half: %s), every file is old or new and Undo restores it all', async tear => {
  const count = phone(FILES, {'draft.ts': TAB});
  const full = app(count);
  await replaceFiles(full.io, targets(count, PATHS));

  for (let killAt = 1; killAt <= full.steps(); killAt++) {
    const p = phone(FILES, {'draft.ts': TAB});
    const wanted = targets(p, PATHS);
    await replaceFiles(app(p, {killAt, tear}).io, wanted).catch(err => {
      if (!(err instanceof Killed)) {
        throw err;
      }
    });
    // The app's copy is whole at every moment.
    for (const [path, text] of p.disk) {
      expect([FILES[path as keyof typeof FILES], NEW[path]]).toContain(text);
    }
    // The next start: the half file in the user's folder is completed before the sync.
    const next = app(p).io;
    await repairReplace(next);
    for (const [path, text] of p.folder) {
      expect([p.disk.get(path), FILES[path as keyof typeof FILES], NEW[path]]).toContain(text);
    }
    await undoReplace(next);
    expect({killAt, disk: contents(p.disk)}).toEqual({killAt, disk: FILES});
    expect({killAt, folder: contents(p.folder)}).toEqual({killAt, folder: FILES});
    expect({killAt, tab: p.tabs.get('draft.ts')}).toEqual({killAt, tab: TAB});
  }
});

test('Undo alone restores a half file, and an Undo that is killed is run again', async () => {
  const count = phone(FILES, {'draft.ts': TAB});
  await replaceFiles(app(count).io, targets(count, PATHS));
  const measure = app(count);
  await undoReplace(measure.io);

  for (let killAt = 1; killAt <= measure.steps(); killAt++) {
    const p = phone(FILES, {'draft.ts': TAB});
    await replaceFiles(app(p).io, targets(p, PATHS));
    await undoReplace(app(p, {killAt, tear: true}).io).catch(() => {});
    await undoReplace(app(p).io);
    expect({killAt, disk: contents(p.disk)}).toEqual({killAt, disk: FILES});
    expect({killAt, folder: contents(p.folder)}).toEqual({killAt, folder: FILES});
    expect({killAt, tab: p.tabs.get('draft.ts')}).toEqual({killAt, tab: TAB});
  }
});

test('a stop while writing the third file says 2 of 5', async () => {
  const p = phone(FILES, {'draft.ts': TAB});
  const real = app(p);
  const save = real.io.save;
  let writes = 0;
  real.io.save = async (path, text) => {
    if (++writes < 3) {
      return save(path, text);
    }
    if (writes === 3) {
      p.folder.set(path, text.slice(0, 4));
      p.disk.set(path, text.slice(0, 4));
    }
    throw new Killed('killed');
  };
  real.io.force = async () => {
    throw new Killed('killed');
  };
  await replaceFiles(real.io, targets(p, PATHS)).catch(() => {});
  // The kill left the record open whatever happened after it.
  const index = JSON.parse(p.journal.get('index.json')!);
  p.journal.set('index.json', JSON.stringify(index.map((r: object) => ({...r, open: true}))));
  const next = app(p).io;
  expect(await lastReplace(next)).toMatchObject({stoppedAfter: 2, files: 5});
  await undoReplace(next);
  expect(contents(p.disk)).toEqual(FILES);
});

test('a file that changed since the search is not written, in the copy or in the folder', async () => {
  for (const change of [
    (p: Phone) => (p.disk.set('crlf.ts', 'newer\n'), p.folder.set('crlf.ts', 'newer\n')),
    (p: Phone) => p.folder.set('crlf.ts', 'another app wrote this\n'),
    (p: Phone) => p.disk.set('crlf.ts', 'the terminal wrote this\n'),
    (p: Phone) => p.tabs.set('crlf.ts', 'typed after the search\n'),
  ]) {
    const p = phone(FILES);
    const wanted = targets(p, ['crlf.ts', 'bom.ts']);
    change(p);
    const before = [p.disk.get('crlf.ts'), p.folder.get('crlf.ts'), p.tabs.get('crlf.ts')];
    const result = await replaceFiles(app(p).io, wanted);
    expect(result.failed).toEqual([{path: 'crlf.ts', reason: 'changed'}]);
    expect([p.disk.get('crlf.ts'), p.folder.get('crlf.ts'), p.tabs.get('crlf.ts')]).toEqual(before);
    expect(p.disk.get('bom.ts')).toBe(NEW['bom.ts']);
  }
});

test('a file that is not UTF-8, a large one and a failing write are named; the others change and the tab keeps its text', async () => {
  const p = phone(FILES, {'draft.ts': TAB});
  const wanted = targets(p, PATHS);
  const {io} = app(p, {failSave: ['draft.ts']});
  const read = io.read;
  io.read = async path => {
    if (path === 'crlf.ts') {
      throw new FileError('NOT_UTF8', 'non-utf8', path);
    }
    if (path === 'bom.ts') {
      throw new FileError('OVERSIZE', 'big', path);
    }
    return read(path);
  };
  const result = await replaceFiles(io, wanted);

  expect(result.failed).toEqual([
    {path: 'crlf.ts', reason: 'it is not a UTF-8 file'},
    {path: 'bom.ts', reason: 'it is larger than 2 MB'},
    {path: 'draft.ts', reason: 'the folder refused the write'},
  ]);
  expect(result.files).toBe(2);
  expect(p.disk.get('crlf.ts')).toBe(FILES['crlf.ts']);
  expect(p.disk.get('draft.ts')).toBe(FILES['draft.ts']);
  expect(p.folder.get('draft.ts')).toBe(FILES['draft.ts']);
  expect(p.tabs.get('draft.ts')).toBe(TAB);
});

test('Undo keeps a file edited after the replace, saved or not, and hands back its old text', async () => {
  const p = phone(FILES);
  const {io} = app(p);
  await replaceFiles(io, targets(p, ['crlf.ts', 'bom.ts', 'no-newline.ts']));
  p.disk.set('crlf.ts', 'edited and saved\n');
  p.folder.set('crlf.ts', 'edited and saved\n');
  p.tabs.set('bom.ts', 'edited, not saved\n');

  const result = await undoReplace(io);

  expect(result.restored).toBe(1);
  expect(result.failed.map(f => f.path)).toEqual(['crlf.ts', 'bom.ts']);
  expect(result.old).toEqual([
    {path: 'crlf.ts', text: FILES['crlf.ts']},
    {path: 'bom.ts', text: FILES['bom.ts']},
  ]);
  expect(p.disk.get('crlf.ts')).toBe('edited and saved\n');
  expect(p.disk.get('bom.ts')).toBe(NEW['bom.ts']);
  expect(p.tabs.get('bom.ts')).toBe('edited, not saved\n');
  expect(p.disk.get('no-newline.ts')).toBe(FILES['no-newline.ts']);
});

test('a journal that cannot be written stops the replace before any file changes', async () => {
  const p = phone(FILES);
  const {io} = app(p);
  io.journal.write = async () => {
    throw new Error('no space');
  };
  await expect(replaceFiles(io, targets(p, PATHS))).rejects.toThrow('no space');
  expect(contents(p.disk)).toEqual(FILES);
});

test('the last 20 replaces are kept, and the oldest goes with its backups', async () => {
  const p = phone({'a.ts': 'useTheme\n'});
  const {io} = app(p);
  for (let i = 0; i < 22; i++) {
    p.disk.set('a.ts', 'useTheme\n');
    p.folder.set('a.ts', 'useTheme\n');
    await replaceFiles(io, targets(p, ['a.ts']));
  }
  expect(await records(io.journal)).toHaveLength(20);
  expect(p.journal.size).toBe(21);
});

test.each([
  ['Preserve Case', {...QUERY, pattern: 'usetheme'}, 'useColors', true, 'useTheme UseTheme USETHEME', 'useColors UseColors USECOLORS'],
  ['a group', {...QUERY, pattern: 'use(\\w+)', isRegExp: true}, 'with$1', false, 'useTheme', 'withTheme'],
  ['case operators', {...QUERY, pattern: '(\\w+) (\\w+)', isRegExp: true}, '\\u$1 \\U$2', false, 'hello world', 'Hello WORLD'],
  ['lower operators', {...QUERY, pattern: '(\\w+)', isRegExp: true}, '\\l$1', false, 'ABC', 'aBC'],
  ['look-ahead', {...QUERY, pattern: 'foo(?=bar)', isRegExp: true}, 'baz', false, 'foobar foo', 'bazbar foo'],
  ['a new line in a CRLF file', QUERY, 'a', false, 'useTheme\r\n', 'a\r\n'],
  ['a dollar in plain text', QUERY, '$1', false, 'useTheme', '$1'],
  ['an empty replacement', QUERY, '', false, 'a useTheme b', 'a  b'],
])('%s: the preview is what is written', (_name, query, replaceText, preserveCase, text, expected) => {
  const rep = replacer(query, replaceText, preserveCase);
  const edits = matchesOf(text, query.pattern, query).map(match => ({match, text: rep(match)}));
  expect(applyReplacements(text, edits)).toBe(expected);
});

test('a new line of the replacement takes the file\'s line ending, and a byte order mark stays', () => {
  const rep = replacer({...QUERY, isRegExp: true}, 'a\\nb', false);
  const text = '\uFEFFuseTheme\r\n';
  expect(applyReplacements(text, matchesOf(text, 'useTheme').map(match => ({match, text: rep(match)})))).toBe('\uFEFFa\r\nb\r\n');
});

test('a match that moved is not replaced', () => {
  const edits = matchesOf('useTheme', 'useTheme').map(match => ({match, text: 'x'}));
  expect(applyReplacements(' useTheme', edits)).toBeUndefined();
});
