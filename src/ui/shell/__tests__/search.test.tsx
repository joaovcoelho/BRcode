/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {expectHouse} from '../../testing/expectHouse';
import ReactTestRenderer from 'react-test-renderer';
import {AppState, Dimensions, FlatList, StyleSheet, Text, View} from 'react-native';
import {Button} from '../../Button';
import {Pressable} from '../../Pressable';
import type {FileMatches, TextSearchRequest} from '../../../core/searchTypes';
import {startTextSearch} from '../../../host/search';
import {chromeTokens, contrastRatio, flatten} from '../../../host/themes';
import {comparePaths, searchRows} from '../../searchModel';
import {replaceQuestion, ResultRow, SearchActions, SearchPane} from '../SearchPane';
import {requestSearch} from '../../searchRequests';
import {refreshChrome} from '../useChrome';
import {useWorkspaceSearch, type SearchState} from '../useWorkspaceSearch';

jest.mock('../../../host/search', () => ({startTextSearch: jest.fn()}));
jest.mock('../../../host/mirror', () => ({
  subscribeMirror: (fn: () => void) => ((mockStatus = fn), () => {}),
  getMirrorStatus: jest.fn(() => ({syncing: false})),
}));
jest.mock('../../../host/workspace', () => ({
  getWorkspaceIdentity: () => ({posixRoot: mockRoot}),
  relativeToWorkspace: (_identity: unknown, uri: string) => uri.replace('file:///w/', ''),
}));
jest.mock('../../../core/search', () => ({searchExcludeGlobs: () => ['**/.git']}));
jest.mock('../../../host/replace', () => ({
  nativeReplaceIo: () => ({tab: () => ({text: null}), read: async () => 'useTheme()'}),
  lastReplace: jest.fn(async () => undefined),
  leftByUndo: jest.fn(async () => []),
  replaceFiles: jest.fn(),
  undoReplace: jest.fn(),
}));
jest.mock('../../../host/scm', () => ({getScmState: () => ({changes: [{uri: 'file:///w/README.md'}]}), refreshScm: async () => {}}));
let mockStatus: (() => void) | undefined;
let mockRoot = '/w';
let mockSettings: Record<string, unknown> = {};
/** What the app answers for a setting nobody set. */
const mockDefault = (key: string) => new (jest.requireActual('../../../core/configuration').ConfigurationService)({}, console).getConfiguration(key);
jest.mock('../../../host/configuration', () => ({getConfiguration: (key: string) => (key in mockSettings ? mockSettings[key] : mockDefault(key)), onConfigurationChange: () => () => {}, storageGet: () => mockStored, storageSet: async (_key: string, value: unknown) => void (mockStored = value)}));
let mockStored: unknown = null;
jest.mock('../../../host/app', () => ({haptic: jest.fn()}));
jest.mock('../../useTreeLines', () => ({useTreeLines: () => ({lines: {mode: 'none'}, touch: {}})}));
jest.mock('../../useEditorTabs', () => ({useEditorTabs: {getState: () => ({dirty: {'file:///w/a.ts': {text: 'unsaved'}}, tabs: [{uri: 'file:///w/src/theme.ts'}]})}}));
const mirror = jest.requireMock('../../../host/mirror');
const replaceHost = jest.requireMock('../../../host/replace');

const match = (line: number, inside = 'useTheme') => ({line, column: 1, endLine: line, endColumn: 9, before: '', inside, after: '()', context: `${inside}()`, contextStart: 0, contextEnd: inside.length});

/** An engine that waits for the test. */
type Engine = {request: TextSearchRequest; emit: (files: FileMatches[]) => void; end: (done?: {limitHit?: boolean; error?: string; lost?: boolean}) => Promise<void>; cancel: jest.Mock};
let engines: Engine[] = [];
const start = startTextSearch as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  engines = [];
  mockSettings = {};
  mockStored = null;
  mockRoot = '/w';
  replaceHost.replaceFiles.mockReset();
  start.mockReset();
  start.mockImplementation((request: TextSearchRequest, emit: Engine['emit']) => {
    let finish!: (done: object) => void;
    const done = new Promise(resolve => (finish = resolve));
    const engine: Engine = {
      request,
      emit: files => ReactTestRenderer.act(() => emit(files)),
      end: async (result = {}) => {
        await ReactTestRenderer.act(async () => finish({limitHit: false, ...result}));
      },
      cancel: jest.fn(),
    };
    engines.push(engine);
    return {ripgrep: true, done, cancel: engine.cancel};
  });
});
afterEach(() => jest.useRealTimers());

const opened = jest.fn();
const openFolder = jest.fn();
let state: SearchState;

function Page({folder}: {folder: string | null}) {
  state = useWorkspaceSearch(folder);
  return (
    <View>
      <SearchActions search={state} />
      <SearchPane search={state} visible onOpen={opened} onOpenFolder={openFolder} onPreview={() => {}} onShowText={() => {}} />
    </View>
  );
}

function render(folder: string | null = 'content://w') {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<Page folder={folder} />);
  });
  const byLabel = (label: string) => tree.root.findAll(n => n.props.accessibilityLabel === label && n.props.onPress)[0];
  const texts = () => tree.root.findAllByType(Text).map(n => [n.props.children].flat().filter(c => typeof c === 'string').join('')).join('\n');
  return {
    tree,
    byLabel,
    texts,
    press: (label: string) => ReactTestRenderer.act(() => byLabel(label).props.onPress()),
    type: (query: string) => ReactTestRenderer.act(() => state.onQuery(query)),
    wait: (ms: number) => ReactTestRenderer.act(() => void jest.advanceTimersByTime(ms)),
    rows: () => tree.root.findByType(FlatList).props.data.map((r: {key: string}) => r.key),
  };
}

const SHOP = [
  {path: 'src/theme.ts', matches: [match(4)]},
  {path: 'src/App.tsx', matches: [match(1), match(8), match(20)]},
  {path: 'README.md', matches: [match(12)]},
];

test('typing searches 300 ms after the last letter, with the unsaved text, grouped in path order', async () => {
  const page = render();
  page.type('use');
  page.wait(200);
  page.type('useTheme');
  page.wait(299);
  expect(start).not.toHaveBeenCalled();
  page.wait(1);
  expect(start).toHaveBeenCalledTimes(1);
  expect(engines[0].request).toMatchObject({pattern: 'useTheme', maxResults: 20000, excludes: ['**/.git'], useIgnoreFiles: true, dirty: [{path: 'a.ts', text: 'unsaved'}]});
  engines[0].emit(SHOP);
  await engines[0].end();
  expect(page.texts()).toContain('5 results in 3 files');
  expect(page.rows().filter((k: string) => !k.includes(':'))).toEqual(['README.md', 'src/App.tsx', 'src/theme.ts']);
  expect(page.tree.root.findAll(n => n.props.testID === 'search-match' && typeof n.type === 'string')).toHaveLength(5);
  expect(page.byLabel('App.tsx, src, 3 results')).toBeTruthy();
});

test('the options search at once and look selected', () => {
  const page = render();
  page.type('abc');
  for (const label of ['Match Case', 'Match Whole Word', 'Use Regular Expression']) {
    page.press(label);
    expect(page.byLabel(label).props.accessibilityState).toEqual({selected: true});
  }
  expect(engines.at(-1)!.request).toMatchObject({isCaseSensitive: true, isWordMatch: true, isRegExp: true});
});

test('with search on type off, Refresh and the keyboard key still search; smart case matches capitals', () => {
  mockSettings = {'search.searchOnType': false, 'search.smartCase': true};
  const page = render();
  page.type('Theme');
  page.wait(1000);
  expect(start).not.toHaveBeenCalled();
  page.press('Refresh');
  expect(engines[0].request.isCaseSensitive).toBe(true);
  ReactTestRenderer.act(() => page.tree.root.findByProps({testID: 'search-query'}).props.onSubmitEditing());
  expect(start).toHaveBeenCalledTimes(2);
});

test('a tap on a match marks the row and gives the file, line and range; a file row folds', async () => {
  const page = render();
  page.type('useTheme');
  page.wait(300);
  engines[0].emit(SHOP);
  await engines[0].end();
  page.press('line 4, useTheme()');
  expect(opened).toHaveBeenCalledWith({uri: 'file:///w/src/theme.ts', name: 'theme.ts', line: 4, range: {startLine: 4, startColumn: 1, endLine: 4, endColumn: 9}});
  expect(page.byLabel('line 4, useTheme()').props.accessibilityState).toEqual({selected: true});
  page.press('App.tsx, src, 3 results');
  expect(page.rows()).not.toContain('src/App.tsx:1:1');
  page.press('Collapse All');
  expect(page.rows()).toEqual(['README.md', 'src/App.tsx', 'src/theme.ts']);
  page.press('Expand All');
  expect(page.rows()).toHaveLength(8);
  page.press('Refresh');
  expect(start).toHaveBeenCalledTimes(2);
  page.press('Clear Search Results');
  expect(page.rows()).toEqual([]);
  expect(state.query).toBe('');
});

test('nothing found, and a wrong pattern that starts no search', async () => {
  const page = render();
  page.type('zzzz');
  page.wait(300);
  await engines[0].end();
  expect(page.texts()).toContain('No results found. Review your configured exclusions and check your gitignore files.');
  page.press('Use Regular Expression');
  start.mockClear();
  page.type('(');
  page.wait(300);
  expect(start).not.toHaveBeenCalled();
  expect(state.error).not.toBe('');
  expect(page.rows()).toEqual([]);
});

test('cancel keeps the rows and says so; a new word drops the old search; leaving the app changes nothing', async () => {
  const listeners: Array<(s: string) => void> = [];
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, fn) => {
    listeners.push(fn as (s: string) => void);
    return {remove: () => {}};
  });
  const page = render();
  page.type('one');
  page.wait(300);
  engines[0].emit([SHOP[0]]);
  expect(page.byLabel('Cancel Search')).toBeUndefined();
  page.wait(2000);
  expect(page.byLabel('Refresh')).toBeUndefined();
  page.press('Cancel Search');
  expect(engines[0].cancel).toHaveBeenCalled();
  engines[0].emit([SHOP[1]]);
  expect(page.rows()).toEqual(['src/theme.ts', 'src/theme.ts:4:1']);
  expect(page.texts()).toContain('The search was stopped.');

  page.type('two');
  page.wait(300);
  page.type('three');
  expect(engines[1].cancel).toHaveBeenCalled();
  expect(page.texts()).not.toContain('stopped');
  engines[1].emit([SHOP[1]]);
  page.wait(300);
  engines[2].emit([SHOP[2]]);
  ReactTestRenderer.act(() => listeners.forEach(fn => (fn('background'), fn('active'))));
  await engines[2].end();
  expect(page.rows()).toEqual(['README.md', 'README.md:12:1']);
  expect(engines[2].request.pattern).toBe('three');
  spy.mockRestore();
});

test('a search whose extension host went away runs again', async () => {
  const page = render();
  page.type('one');
  page.wait(300);
  engines[0].emit(SHOP);
  await engines[0].end({lost: true});
  expect(engines).toHaveLength(2);
  engines[1].emit([SHOP[2]]);
  await engines[1].end();
  expect(page.texts()).toContain('1 result in 1 file');
});

test('cut results, no folder, and a folder still being copied', async () => {
  mockSettings = {'search.maxResults': 3};
  const page = render();
  page.type('useTheme');
  page.wait(300);
  expect(engines[0].request.maxResults).toBe(3);
  engines[0].emit([SHOP[1]]);
  await engines[0].end({limitHit: true});
  expect(page.texts()).toContain('The result set only contains a subset of all matches. Be more specific in your search to narrow down the results.');

  const none = render(null);
  expect(none.texts()).toContain('Open a folder to search.');
  expectHouse(none.tree, 'Open Folder'); // US4-AC2
  none.press('Open Folder');
  expect(openFolder).toHaveBeenCalled();

  mirror.getMirrorStatus.mockReturnValue({syncing: true, progress: {done: 1, total: 9, initial: true}});
  expect(render().texts()).toContain('The folder is still being copied. Results may be incomplete.');
  mirror.getMirrorStatus.mockReturnValue({syncing: false});
});

test('another folder empties the page', async () => {
  const page = render();
  page.type('x');
  page.wait(300);
  engines[0].emit(SHOP);
  await engines[0].end();
  mockRoot = '/other';
  ReactTestRenderer.act(() => page.tree.update(<Page folder="content://other" />));
  expect(state.query).toBe('');
  expect(page.rows()).toEqual([]);
});

/** A search for "useTheme" that found the shop's matches. */
async function searched(page = render()) {
  page.type('useTheme');
  page.wait(300);
  engines.at(-1)!.emit(SHOP);
  await engines.at(-1)!.end();
  return page;
}
const settle = () => ReactTestRenderer.act(async () => {});
const disabled = (page: ReturnType<typeof render>) => !!page.byLabel('Replace All').props.accessibilityState.disabled;

test('with a replace text each row shows old and new, and nothing is written', async () => {
  const page = await searched();
  page.press('Toggle Replace');
  ReactTestRenderer.act(() => state.onReplaceText('useColors'));
  expect(page.byLabel('line 4, useTheme(), replace with useColors')).toBeTruthy();
  expect(page.tree.root.findAll(n => n.props.testID === 'search-replacement' && typeof n.type === 'string')).toHaveLength(5);
  expect(replaceQuestion(state)).toBe("Replace 5 occurrences across 3 files with 'useColors'?");
  ReactTestRenderer.act(() => state.onReplaceText(''));
  expect(replaceQuestion(state)).toBe('Replace 5 occurrences across 3 files?');
  expect(replaceHost.replaceFiles).not.toHaveBeenCalled();
});

test('Replace All waits for the complete results of the current text', async () => {
  const page = await searched();
  page.press('Toggle Replace');
  expect(disabled(page)).toBe(false);
  page.type('useThemes');
  expect(disabled(page)).toBe(true);
  page.wait(300);
  engines.at(-1)!.emit(SHOP);
  expect(disabled(page)).toBe(true);
  await engines.at(-1)!.end();
  expect(disabled(page)).toBe(false);

  let finish!: (result: object) => void;
  replaceHost.replaceFiles.mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
  let replacing!: Promise<void>;
  ReactTestRenderer.act(() => {
    replacing = state.onReplaceAll();
  });
  expect(disabled(page)).toBe(true);
  await ReactTestRenderer.act(async () => {
    finish({files: 3, occurrences: 5, failed: [], written: [], newer: []});
    await replacing;
  });
});

test('Replace All writes the matches listed and not dismissed, then says what it did and what it left', async () => {
  const page = await searched();
  page.press('Toggle Replace');
  ReactTestRenderer.act(() => state.onReplaceText('useColors'));
  ReactTestRenderer.act(() => state.onDismiss('README.md'));
  ReactTestRenderer.act(() => state.onDismiss('src/App.tsx', SHOP[1].matches[0]));
  replaceHost.lastReplace.mockResolvedValue({occurrences: 2, files: 1});
  replaceHost.replaceFiles.mockResolvedValueOnce({files: 1, occurrences: 2, failed: [{path: 'src/theme.ts', reason: 'changed'}], written: [], newer: ['src/App.tsx']});
  const searches = start.mock.calls.length;

  await ReactTestRenderer.act(() => state.onReplaceAll());

  const targets = replaceHost.replaceFiles.mock.calls.at(-1)[1];
  expect(targets.map((t: {path: string; edits: unknown[]}) => [t.path, t.edits.length])).toEqual([['src/App.tsx', 2], ['src/theme.ts', 1]]);
  expect(page.texts()).toContain("Replaced 2 occurrences across 1 file with 'useColors'.");
  expect(page.texts()).toContain('1 file changed since the search and was not replaced: theme.ts');
  expect(page.texts()).toContain('App.tsx has newer text in its tab, not saved.');
  expect(page.byLabel('Undo')).toBeTruthy();
  expect(start.mock.calls.length).toBe(searches + 1);
  replaceHost.lastReplace.mockResolvedValue(undefined);
});

test('one match alone is replaced, and a dismissed one behind it on the line stays out', async () => {
  const page = render();
  page.press('Toggle Replace');
  ReactTestRenderer.act(() => state.onReplaceText('useColors'));
  const line = [match(4), {...match(4), column: 20, endColumn: 28}, {...match(4), column: 40, endColumn: 48}];
  const found = [{path: 'a.ts', matches: line}];
  page.type('useTheme');
  page.wait(300);
  engines.at(-1)!.emit(found);
  await engines.at(-1)!.end();
  ReactTestRenderer.act(() => state.onDismiss('a.ts', line[2]));
  replaceHost.replaceFiles.mockResolvedValueOnce({files: 1, occurrences: 1, failed: [], written: [], newer: []});

  await ReactTestRenderer.act(() => state.onReplace('a.ts', line[0]));

  expect(replaceHost.replaceFiles.mock.calls.at(-1)[1][0].edits).toEqual([{match: line[0], text: 'useColors'}]);
  // One letter longer: the dismissed match moved with the line.
  engines.at(-1)!.emit([{path: 'a.ts', matches: [{...line[1], column: 21}, {...line[2], column: 41}]}]);
  await engines.at(-1)!.end();
  expect(page.rows()).toEqual(['a.ts', 'a.ts:4:21']);
});

test('the last replace stays with its Undo through a new search; an Undo names what it left', async () => {
  replaceHost.lastReplace.mockResolvedValue({occurrences: 5, files: 3});
  const page = render();
  await settle();
  expect(page.texts()).toContain('Last replace: 5 in 3 files');
  await searched(page);
  replaceHost.undoReplace.mockResolvedValueOnce({restored: 2, newer: [], failed: [{path: 'src/theme.ts', reason: 'changed'}], old: [{path: 'src/theme.ts', text: 'old'}]});
  await ReactTestRenderer.act(() => state.onUndo());
  expect(page.texts()).toContain('theme.ts changed after the replace and was not restored.');
  expect(page.byLabel('Show old text')).toBeTruthy();

  replaceHost.leftByUndo.mockResolvedValueOnce([{path: 'src/theme.ts', text: 'old'}]);
  const restarted = render();
  await settle();
  expect(restarted.texts()).toContain('Not restored by Undo: theme.ts');
  expect(restarted.byLabel('Show old text')).toBeTruthy();

  replaceHost.lastReplace.mockResolvedValue({occurrences: 5, files: 5, stoppedAfter: 2});
  const next = render();
  await settle();
  expect(next.texts()).toContain('Replace stopped after 2 of 5 files.');
  replaceHost.lastReplace.mockResolvedValue(undefined);
});

test('files to include and exclude are VS Code globs, and a filter that hides everything is named', async () => {
  const page = render();
  page.press('Toggle Search Details');
  page.type('useTheme');
  ReactTestRenderer.act(() => state.onInclude('*.go'));
  page.wait(300);
  expect(engines.at(-1)!.request.includes).toEqual(['**/*.go/**', '**/*.go']);
  await engines.at(-1)!.end();
  expect(page.texts()).toContain("No results found in '*.go'.");
  ReactTestRenderer.act(() => state.onExclude('src/App.tsx'));
  page.wait(300);
  expect(engines.at(-1)!.request.excludes).toEqual(['**/.git', '**/src/App.tsx/**', '**/src/App.tsx']);
  await engines.at(-1)!.end();
  expect(page.texts()).toContain("No results found in '*.go' excluding 'src/App.tsx'.");
  ReactTestRenderer.act(() => state.onInclude(''));
  page.wait(300);
  await engines.at(-1)!.end();
  expect(page.texts()).toContain("No results found excluding 'src/App.tsx'.");
});

test('exclude settings off, open editors and changed files', async () => {
  const page = await searched();
  page.press('Toggle Search Details');
  page.press('Use Exclude Settings and Ignore Files');
  expect(engines.at(-1)!.request).toMatchObject({excludes: [], useIgnoreFiles: false});
  expect(page.texts()).toContain('Exclude settings and ignore files are disabled');
  page.press('enable');
  expect(engines.at(-1)!.request).toMatchObject({excludes: ['**/.git'], useIgnoreFiles: true});

  page.press('Search only in Open Editors');
  expect(engines.at(-1)!.request.only).toEqual(['src/theme.ts']);
  page.press('Search only in Changed Files (Source Control)');
  expect(engines.at(-1)!.request.only).toEqual(['README.md']);
  expect(page.byLabel('Search only in Open Editors').props.accessibilityState).toEqual({selected: false});
});

test('earlier searches come back, newest first, by the button and the arrow keys; the fields are kept', () => {
  const page = render();
  for (const word of ['useTheme', 'Color']) {
    page.type(word);
    ReactTestRenderer.act(() => state.onSubmit());
  }
  page.type('');
  page.press('Recent searches');
  expect(page.tree.root.findAll(n => /^Search for /.test(n.props.accessibilityLabel ?? '') && n.props.onPress && typeof n.type !== 'string').map(n => n.props.accessibilityLabel)).toEqual(
    expect.arrayContaining(['Search for Color', 'Search for useTheme']),
  );
  expect(state.history.searches.slice(0, 2)).toEqual(['Color', 'useTheme']);

  const up = () => ReactTestRenderer.act(() => page.tree.root.findAll(n => !!n.props.onKeyDown && n.findAll(c => c.props.testID === 'search-query').length > 0).at(-1)!.props.onKeyDown({nativeEvent: {key: 'ArrowUp'}}));
  up();
  expect(state.query).toBe('Color');
  up();
  expect(state.query).toBe('useTheme');

  ReactTestRenderer.act(() => state.onReplaceText('x'));
  page.wait(600);
  render();
  expect(state).toMatchObject({query: 'useTheme', replace: 'x'});
  expect(replaceHost.replaceFiles).toHaveBeenCalledTimes(0);
});

test('a command opens Replace and seeds the search', () => {
  render();
  ReactTestRenderer.act(() => requestSearch({showReplace: true, query: 'useTheme'}));
  expect(state).toMatchObject({showReplace: true, query: 'useTheme'});
  expect(engines.at(-1)!.request.pattern).toBe('useTheme');
});

test('the copying note shows for any full sync with progress, and its end searches again, keeping the marked row', async () => {
  mirror.getMirrorStatus.mockReturnValue({syncing: true, progress: {done: 204, total: 5119, initial: false}});
  const page = await searched();
  expect(page.texts()).toContain('The folder is still being copied. Results may be incomplete.');
  ReactTestRenderer.act(() => void state.pick('src/theme.ts', SHOP[0].matches[0], 'src/theme.ts:4:1'));
  state.scroll.current = 120;
  const searches = start.mock.calls.length;

  mirror.getMirrorStatus.mockReturnValue({syncing: false});
  ReactTestRenderer.act(() => mockStatus!());

  expect(start.mock.calls.length).toBe(searches + 1);
  expect(page.rows()).toHaveLength(8);
  engines.at(-1)!.emit([...SHOP, {path: 'z.ts', matches: [match(1)]}]);
  expect(page.rows()).toHaveLength(8);
  await engines.at(-1)!.end();
  expect(page.rows()).toHaveLength(10);
  expect(state.selected).toBe('src/theme.ts:4:1');
  expect(state.scroll.current).toBe(120);
});

test('a starting host is not called missing, and ripgrep runs the query once it is ready', async () => {
  let ready!: () => void;
  start.mockImplementationOnce((request: TextSearchRequest, emit: Engine['emit']) => {
    emit([SHOP[0]]);
    return {ripgrep: false, failed: false, ready: new Promise<void>(resolve => (ready = resolve)), done: Promise.resolve({limitHit: false}), cancel: jest.fn()};
  });
  const page = render();
  page.type('useTheme');
  page.wait(300);
  await settle();
  expect(page.texts()).not.toContain('not running');
  await ReactTestRenderer.act(async () => ready());
  expect(engines).toHaveLength(1);
  await engines[0].end();

  start.mockImplementationOnce(() => ({ripgrep: false, failed: true, done: Promise.resolve({limitHit: false}), cancel: jest.fn()}));
  page.type('other');
  page.wait(300);
  await settle();
  expect(page.texts()).toContain('The extension host is not running: ignore files are not applied.');
});

test('files at a level come before subfolders, by name', () => {
  expect(['src/b.ts', 'z.md', 'src/a/x.ts', 'src/a10.ts', 'src/a2.ts'].sort(comparePaths)).toEqual(['z.md', 'src/a2.ts', 'src/a10.ts', 'src/b.ts', 'src/a/x.ts']);
});

test('auto collapse folds a file with more than 10 results', () => {
  const big = {path: 'big', matches: Array.from({length: 11}, (_, i) => match(i + 1))};
  expect(searchRows([big], {}, 'auto')).toHaveLength(1);
  expect(searchRows([big], {}, 'alwaysExpand')).toHaveLength(12);
});

test.each(['Dark 2026', 'Light 2026'])('highlighted and row text reach 4.5 to 1 in %s', id => {
  const t = chromeTokens(id);
  for (const [fg, bg] of [[t.fg, t.sidebar], [t.rowFocusedFg, flatten(t.rowFocused, t.sidebar)]]) {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(4.5);
    for (const highlight of [t.matchBg, t.removedBg, t.insertedBg]) {
      expect(contrastRatio(flatten(fg, bg), flatten(highlight, bg))).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('time to render 2000 result rows', () => {
  const rows = searchRows([{path: 'big.ts', matches: Array.from({length: 2000}, (_, i) => match(i + 1))}], {}, 'alwaysExpand').slice(1);
  jest.useRealTimers();
  const from = Date.now();
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(
      <View>
        {rows.map(row => (
          <ResultRow key={row.key} row={row} height={48} selected={false} activeFolder={false} lineNumber digits={4} lines={{mode: 'none'} as never} press={() => {}} hold={() => {}} />
        ))}
      </View>,
    );
  });
  console.log(`2000 search rows rendered in ${Date.now() - from} ms (test renderer on this machine, all mounted)`);
});

const style = (node: ReactTestRenderer.ReactTestInstance) => StyleSheet.flatten(node.props.style) as Record<string, number>;
const host = (tree: ReactTestRenderer.ReactTestRenderer, testID: string) => tree.root.find(n => n.props.testID === testID && typeof n.type === 'string');
/** The labels of the buttons drawn inside a field's box. */
const inside = (tree: ReactTestRenderer.ReactTestRenderer, field: string) =>
  [...new Set(host(tree, `${field}-box`).findAll(n => !!n.props.onPress && !!n.props.accessibilityLabel).map(n => n.props.accessibilityLabel))];
function display(zoom: number, fontScale: number) {
  mockSettings = {'window.zoomLevel': zoom};
  Dimensions.set({window: {width: 411, height: 914, scale: 1, fontScale}, screen: {width: 411, height: 914, scale: 1, fontScale}});
  ReactTestRenderer.act(refreshChrome);
}
/** Height of every button and field on the page, below the title row. */
function sizes(page: ReturnType<typeof render>) {
  const buttons = page.tree.root
    .findByType(SearchPane)
    .findAll(n => typeof n.type === 'function' && n.type.name === 'IconButton')
    .map(n => n.findByType(Pressable));
  return {
    buttons: buttons.map(n => [style(n).width, style(n).height]),
    fields: ['search-query', 'search-replace', 'search-include', 'search-exclude'].map(id => style(host(page.tree, `${id}-box`)).minHeight),
    rows: page.tree.root.findByType(FlatList).props.getItemLayout(null, 0).length,
  };
}
async function everything() {
  const page = await searched();
  page.press('Toggle Replace');
  page.press('Toggle Search Details');
  return page;
}

test('US2-AC1: the three options sit inside the query field, and Match Case looks selected and searches again', () => {
  const page = render();
  page.type('needle');
  expect(inside(page.tree, 'search-query')).toEqual(['Match Case', 'Match Whole Word', 'Use Regular Expression']);
  page.press('Match Case');
  expect(page.byLabel('Match Case').props.accessibilityState).toEqual({selected: true});
  expect(engines.at(-1)!.request.isCaseSensitive).toBe(true);
});

test('US2-AC7: an empty field offers Recent searches inside it; a row runs the search and the button goes', () => {
  const page = render();
  page.type('needle');
  ReactTestRenderer.act(() => state.onSubmit());
  page.type('');
  expect(inside(page.tree, 'search-query')).toContain('Recent searches');
  page.press('Recent searches');
  expect(style(page.byLabel('Search for needle')).minHeight).toBe(32);
  page.press('Search for needle');
  expect(state.query).toBe('needle');
  expect(page.byLabel('Recent searches')).toBeUndefined();
});

test('US2-AC2: Preserve Case is inside the Replace field and Replace All beside it', async () => {
  const page = await everything();
  expect(inside(page.tree, 'search-replace')).toEqual(['Preserve Case']);
  expect(page.byLabel('Replace All')).toBeTruthy();
});

test('US2-AC3: the include and exclude buttons sit inside their fields; "..." stays on the first line under the fields', async () => {
  const page = await searched();
  const first = () => host(page.tree, 'search-first-line').findAll(n => n.props.accessibilityLabel === 'Toggle Search Details' && !!n.props.onPress).length;
  expect(first()).toBeGreaterThan(0);
  page.press('Toggle Search Details');
  expect(first()).toBeGreaterThan(0);
  expect(inside(page.tree, 'search-include')).toEqual(['Search only in Changed Files (Source Control)', 'Search only in Open Editors']);
  expect(inside(page.tree, 'search-exclude')).toEqual(['Use Exclude Settings and Ignore Files']);
});

test('US1-AC1: rows, fields and buttons are 32 dp at app zoom 0', async () => {
  display(0, 1);
  const page = await everything();
  const {buttons, fields, rows} = sizes(page);
  expect(buttons.length).toBeGreaterThanOrEqual(10);
  expect(new Set(buttons.flat())).toEqual(new Set([32]));
  expect(fields).toEqual([32, 32, 32, 32]);
  expect(rows).toBe(32);
});

test('US1-AC3: at zoom 2 and the largest font no button passes 40 dp and rows grow for their text', async () => {
  display(2, 2);
  const page = await everything();
  const {buttons, rows} = sizes(page);
  expect(new Set(buttons.flat())).toEqual(new Set([40]));
  expect(style(page.byLabel('Refresh')).width).toBe(48);
  // 14 sp at zoom 2 is 20; twice that for the font, and its line.
  expect(rows).toBe(56);
  display(0, 1);
});

test('FR-15: at zoom 2 the shared button is drawn at most 40 dp high', () => {
  display(2, 1);
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<Button label="Retry" />);
  });
  const face = StyleSheet.flatten(tree.root.findAllByProps({testID: 'button-face'})[0].props.style);
  const label = StyleSheet.flatten(tree.root.findByType(Text).props.style);
  expect(face.minHeight).toBe(40);
  expect(label.fontSize * 1.2 + 2 * face.paddingVertical).toBeLessThanOrEqual(40);
  ReactTestRenderer.act(() => tree.unmount());
  display(0, 1);
});

test.each([
  [0, 1, 'e.g. *.ts, src/**/include', 'e.g. *.ts, src/**/exclude'],
  [2, 1, 'e.g. *.ts, src/**', 'e.g. *.ts, src/**'],
  [2, 2, 'e.g. *.ts', 'e.g. *.ts'],
])('the hints are those of VS Code, shorter only for enlarged text (zoom %d, font %d)', async (zoom, fontScale, include, exclude) => {
  display(zoom, fontScale);
  const page = await everything();
  const hint = (id: string) => page.tree.root.findAllByProps({testID: id})[0].props.placeholder;
  expect([hint('search-include'), hint('search-exclude')]).toEqual([include, exclude]);
  display(0, 1);
});
