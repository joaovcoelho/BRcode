/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {AppState, FlatList, Text, View} from 'react-native';
import type {FileMatches, TextSearchRequest} from '../../../core/searchTypes';
import {startTextSearch} from '../../../host/search';
import {chromeTokens, contrastRatio, flatten} from '../../../host/themes';
import {comparePaths, searchRows} from '../../searchModel';
import {ResultRow, SearchActions, SearchPane} from '../SearchPane';
import {useWorkspaceSearch, type SearchState} from '../useWorkspaceSearch';

jest.mock('../../../host/search', () => ({startTextSearch: jest.fn()}));
jest.mock('../../../host/mirror', () => ({subscribeMirror: () => () => {}, getMirrorStatus: jest.fn(() => ({syncing: false}))}));
jest.mock('../../../host/workspace', () => ({
  getWorkspaceIdentity: () => ({posixRoot: '/w'}),
  relativeToWorkspace: (_identity: unknown, uri: string) => uri.replace('file:///w/', ''),
}));
jest.mock('../../../core/search', () => ({searchExcludeGlobs: () => ['**/.git']}));
let mockSettings: Record<string, unknown> = {};
jest.mock('../../../host/configuration', () => ({getConfiguration: (key: string) => mockSettings[key], onConfigurationChange: () => () => {}}));
jest.mock('../../../host/app', () => ({haptic: jest.fn()}));
jest.mock('../../useTreeLines', () => ({useTreeLines: () => ({lines: {mode: 'none'}, touch: {}})}));
jest.mock('../../useEditorTabs', () => ({useEditorTabs: {getState: () => ({dirty: {'file:///w/a.ts': {text: 'unsaved'}}})}}));
const mirror = jest.requireMock('../../../host/mirror');

const match = (line: number, inside = 'useTheme') => ({line, column: 1, endLine: line, endColumn: 9, before: '', inside, after: '()'});

/** An engine that waits for the test. */
type Engine = {request: TextSearchRequest; emit: (files: FileMatches[]) => void; end: (done?: {limitHit?: boolean; error?: string; lost?: boolean}) => Promise<void>; cancel: jest.Mock};
let engines: Engine[] = [];
const start = startTextSearch as jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  engines = [];
  mockSettings = {};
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
      <SearchPane search={state} visible onOpen={opened} onOpenFolder={openFolder} />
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
  none.press('Open Folder');
  expect(openFolder).toHaveBeenCalled();

  mirror.getMirrorStatus.mockReturnValue({syncing: true, progress: {initial: true}});
  expect(render().texts()).toContain('The folder is still being copied. Results may be incomplete.');
  mirror.getMirrorStatus.mockReturnValue({syncing: false});
});

test('another folder empties the page', async () => {
  const page = render();
  page.type('x');
  page.wait(300);
  engines[0].emit(SHOP);
  await engines[0].end();
  ReactTestRenderer.act(() => page.tree.update(<Page folder="content://other" />));
  expect(state.query).toBe('');
  expect(page.rows()).toEqual([]);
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
    expect(contrastRatio(flatten(fg, bg), flatten(t.matchBg, bg))).toBeGreaterThanOrEqual(4.5);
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
          <ResultRow key={row.key} row={row} height={48} selected={false} activeFolder={false} lineNumber lines={{mode: 'none'} as never} press={() => {}} />
        ))}
      </View>,
    );
  });
  console.log(`2000 search rows rendered in ${Date.now() - from} ms (test renderer on this machine, all mounted)`);
});
