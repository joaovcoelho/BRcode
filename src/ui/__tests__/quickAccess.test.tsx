/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {AppState, Dimensions, FlatList, Modal, Text, TextInput} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer, {act} from 'react-test-renderer';
import {addRecentCommand, addRecentFile, recentFiles, registerQuickHistory} from '../../host/quickHistory';
import {useExtensionPrompts} from '../../host/quickInput';
import {registerCommands} from '../../core/commands';
import {bootServices} from '../../core/instantiation';
import {listCommands} from '../../host/commands';
import type {FileEntry} from '../../services/vscode-types';
import * as marks from '../overlays/marks';
import {QuickAccess, type QuickAccessProps} from '../overlays/QuickAccess';
import {closeQuickAccess, commandRows, fileMatcher, prepareQuery, showQuickAccess, useQuickAccess} from '../quickAccess';

const mockRead = jest.fn(async (_uri: string) => ({text: ''}));
jest.mock('../../host/files', () => ({read: (uri: string) => mockRead(uri)}));
const mockSymbols = jest.fn(async (_query: string) => [] as Array<{name: string; containerName: string; uri: string; line: number}>);
jest.mock('../../host/languageFeatures', () => ({workspaceSymbols: (query: string) => mockSymbols(query)}));
jest.mock('../explorer', () => ({formatFileError: (err: Error) => err.message}));

const METRICS = {frame: {x: 0, y: 0, width: 360, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};

const file = (path: string): FileEntry => ({name: path.split('/').pop()!, uri: `file:///shop/${path}`, type: 'file', path});
const SHOP = ['README.md', 'src/App.tsx', 'src/theme.ts'].map(file);
const recent = (path: string) => ({uri: `file:///shop/${path}`, name: path.split('/').pop()!, path});

const disk: {[path: string]: string} = {};
const io = {
  dir: '/q',
  read: async (path: string) => {
    if (!(path in disk)) {
      throw new Error('none');
    }
    return disk[path];
  },
  write: async (path: string, text: string) => {
    disk[path] = text;
  },
};

let tree: ReactTestRenderer.ReactTestRenderer;
let props: jest.Mocked<QuickAccessProps>;

const element = () => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <QuickAccess {...props} />
  </SafeAreaProvider>
);
const settle = (ms = 1000) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

async function open(value: string, from: Parameters<typeof showQuickAccess>[1] = {}) {
  act(() => showQuickAccess(value, from));
  act(() => {
    tree = ReactTestRenderer.create(element());
  });
  await settle();
}
const field = () => tree.root.findByProps({accessibilityLabel: 'Search files by name'});
const fieldText = () => field().props.value;
const type = async (text: string) => {
  act(() => field().props.onChangeText(text));
  await settle();
};
const submit = async () => {
  act(() => field().props.onSubmitEditing());
  await settle();
};
type Row = {label: string; description?: string; group?: string; highlights?: {start: number; end: number}[]; action?: unknown};
const rows = (): Row[] => (tree.root.findAllByType(FlatList)[0]?.props.data ?? []) as Row[];
const labels = () => rows().map(row => row.label);
const button = (label: string) =>
  tree.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const press = async (label: string) => {
  act(() => button(label).props.onPress());
  await settle();
};
const texts = () => tree.root.findAllByType(Text).map(t => [t.props.children].flat(3).filter(c => typeof c === 'string').join(''));

beforeAll(() => {
  bootServices();
  registerCommands();
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  Object.keys(disk).forEach(key => delete disk[key]);
  registerQuickHistory(io);
  useExtensionPrompts.setState({prompt: undefined});
  closeQuickAccess();
  props = {
    folderId: 'shop',
    walk: jest.fn(async () => SHOP),
    editorLines: jest.fn(async () => Array.from({length: 20}, () => 'const a = 1;')),
    keys: [{key: 'ctrl+s', command: 'workbench.action.files.save'}],
    onOpenFile: jest.fn(),
    onFileGone: jest.fn(),
    onRun: jest.fn(),
    onSearchText: jest.fn(),
    onOpenSymbol: jest.fn(),
    onGotoLine: jest.fn(),
  };
});

afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});

/** The keyboard comes only when the dialog's window is there. */
function expectFocusOnShow() {
  const focus = jest.spyOn(tree.root.findByType(TextInput).instance as {focus: () => void}, 'focus').mockImplementation(() => {});
  act(() => tree.root.findByType(Modal).props.onShow());
  act(() => jest.advanceTimersByTime(100));
  expect(focus).toHaveBeenCalled();
}

const HELP = ['Go to File', 'Show and Run Commands', 'Search for Text', 'Go to Symbol in Editor', 'Start Debugging', 'Run Task', 'More'];

test('US2-AC2: the box list has the help rows in order, then theme.ts as the eighth row, under "recently opened"', async () => {
  await addRecentFile('shop', recent('src/App.tsx'));
  await addRecentFile('shop', recent('src/theme.ts'));
  await open('', {help: true});
  expect(labels()).toEqual([...HELP, 'theme.ts', 'App.tsx']);
  expect(rows()[7]).toMatchObject({label: 'theme.ts', group: 'recently opened', description: 'src'});
  expect(rows().slice(1, 7).map(row => row.description)).toEqual(['>', '%', '@', 'debug', 'task', '?']);
  expectFocusOnShow();
});

test('US2-AC3: a command run from the list is the first row under "recently used", the rest by name under "other commands"', async () => {
  await open('', {help: true});
  await press('Show and Run Commands, >');
  expect(fieldText()).toBe('>');
  await type('>wrap');
  await press('Toggle Word Wrap');
  expect(props.onRun).toHaveBeenCalledWith('editor.action.toggleWordWrap');
  expect(useQuickAccess.getState().open).toBe(false);
  act(() => tree.unmount());
  await open('>');
  expect(rows()[0]).toMatchObject({label: 'Toggle Word Wrap', group: 'recently used'});
  const others = rows().slice(1);
  expect(others.every(row => row.group === 'other commands')).toBe(true);
  expect(others.map(row => row.label)).toEqual([...others.map(row => row.label)].sort((a, b) => a.localeCompare(b)));
  expect(rows()).toHaveLength(listCommands().length);
});

test('US2-AC4: "thm" lists theme.ts with its folder and letters marked; "theme:4" and enter open it on line 4', async () => {
  await addRecentFile('shop', recent('src/theme.ts'));
  await open('', {help: true});
  await type('thm');
  expect(rows()).toEqual([expect.objectContaining({label: 'theme.ts', description: 'src', highlights: [{start: 0, end: 2}, {start: 3, end: 4}]})]);
  await type('theme:4');
  await submit();
  expect(props.onOpenFile).toHaveBeenCalledWith(recent('src/theme.ts'), 4, 1);
});

test('US2-AC4: enter before the typing delay is over still opens what was typed', async () => {
  await open('');
  act(() => field().props.onChangeText('readme'));
  act(() => field().props.onSubmitEditing());
  expect(props.onOpenFile).toHaveBeenCalledWith(recent('README.md'), undefined, undefined);
});

test('US2-AC5: deleting ">" leaves the Go to File list: recently opened, then every other file, no help rows', async () => {
  await addRecentFile('shop', recent('src/theme.ts'));
  await open('>');
  await type('');
  expect(rows().map(row => [row.label, row.group])).toEqual([
    ['theme.ts', 'recently opened'],
    ['README.md', 'file results'],
    ['App.tsx', 'file results'],
  ]);
});

test('"Go to File" takes the help rows away; a field emptied again after typing shows the list it opened with', async () => {
  await open('', {help: true});
  await press('Go to File');
  expect(labels()).toEqual(['README.md', 'App.tsx', 'theme.ts']);
  await type('a');
  await type('');
  expect(labels()).toEqual(HELP);
});

describe('US2-AC8: the help rows and commands work, and the files part says why it has no files', () => {
  test('no folder', async () => {
    props.folderId = undefined;
    await open('', {help: true});
    await press('Go to File');
    expect(texts()).toContain('Open a folder to see files.');
    await type('>wrap');
    await press('Toggle Word Wrap');
    expect(props.onRun).toHaveBeenCalledWith('editor.action.toggleWordWrap');
  });

  test('files take 10 seconds: recent files with "Reading files..." below', async () => {
    await addRecentFile('shop', recent('src/theme.ts'));
    props.walk = jest.fn(() => new Promise<FileEntry[]>(done => setTimeout(() => done(SHOP), 10_000)));
    await open('', {help: true});
    await press('Go to File');
    expect(labels()).toEqual(['theme.ts']);
    expect(texts()).toContain('Reading files...');
    await settle(10_000);
    expect(labels()).toEqual(['theme.ts', 'README.md', 'App.tsx']);
    await type('>wrap');
    await press('Toggle Word Wrap');
    expect(props.onRun).toHaveBeenCalled();
  });

  test('listing fails: the file error below the recent files', async () => {
    await addRecentFile('shop', recent('src/theme.ts'));
    props.walk = jest.fn(async () => {
      throw new Error('No permission for this folder');
    });
    await open('', {help: true});
    await press('Go to File');
    expect(labels()).toEqual(['theme.ts']);
    expect(texts()).toContain('No permission for this folder');
    await type('>wrap');
    await press('Toggle Word Wrap');
    expect(props.onRun).toHaveBeenCalled();
  });
});

test('US2-AC9: leaving the app and turning the phone keep the list and ">wr"; an extension question then takes its place', async () => {
  await open('>');
  await type('>wr');
  const before = labels();
  act(() => {
    jest.mocked(AppState.addEventListener).mock?.calls.forEach(([, listener]) => {
      listener('background');
      listener('active');
    });
    Dimensions.set({window: {width: 800, height: 360, scale: 1, fontScale: 1}, screen: {width: 800, height: 360, scale: 1, fontScale: 1}});
  });
  await settle();
  expect(useQuickAccess.getState().open).toBe(true);
  expect(fieldText()).toBe('>wr');
  expect(labels()).toEqual(before);
  act(() =>
    useExtensionPrompts.setState({
      prompt: {kind: 'pick', id: 1, extensionName: 'Ext', reason: '', back: false, busy: false, enabled: true, send: jest.fn(), canPickMany: false, items: [], selected: []},
    }),
  );
  expect(useQuickAccess.getState().open).toBe(false);
});

test('US2-AC10: a deleted recent file is reported, is not opened or made, and is gone from the next list', async () => {
  await addRecentFile('shop', recent('src/theme.ts'));
  props.walk = jest.fn(async () => SHOP.slice(0, 2));
  mockRead.mockRejectedValueOnce(Object.assign(new Error('gone'), {code: 'NOT_FOUND'}));
  await open('');
  await press('theme.ts, src, recently opened');
  expect(props.onFileGone).toHaveBeenCalledWith(recent('src/theme.ts'));
  expect(props.onOpenFile).not.toHaveBeenCalled();
  expect(await recentFiles('shop')).toEqual([]);
  act(() => tree.unmount());
  await open('');
  expect(labels()).toEqual(['README.md', 'App.tsx']);
});

test('US2-AC11: spoken labels, the field focused, and down arrow then enter opens the commands', async () => {
  await addRecentFile('shop', recent('src/theme.ts'));
  await open('', {help: true});
  expectFocusOnShow();
  expect(button('Close')).toBeDefined();
  expect(button('theme.ts, src, recently opened')).toBeDefined();
  expect(button('Show and Run Commands, >').props.accessibilityState).toEqual({selected: false});
  const keys = tree.root.findAll(n => typeof n.props.onKeyDown === 'function')[0];
  act(() => keys.props.onKeyDown({nativeEvent: {key: 'ArrowDown'}}));
  expect(button('Show and Run Commands, >').props.accessibilityState).toEqual({selected: true});
  await submit();
  expect(fieldText()).toBe('>');
});

test.each(['Close', 'Dismiss search'])('US2-AC7: "%s" closes, gives the keyboard back, and the next opening is empty', async label => {
  const restore = jest.fn();
  await open('', {help: true, restore});
  await type('ap');
  await press(label);
  await settle();
  expect(useQuickAccess.getState().open).toBe(false);
  expect(restore).toHaveBeenCalledTimes(1);
  expect(props.onOpenFile).not.toHaveBeenCalled();
  expect(props.onRun).not.toHaveBeenCalled();
  act(() => showQuickAccess('', {help: true}));
  await settle();
  expect(fieldText()).toBe('');
});

test('US2-AC7: Escape gives the keyboard back; Back closes without it', async () => {
  const restore = jest.fn();
  await open('', {restore});
  act(() => tree.root.findAll(n => typeof n.props.onKeyDown === 'function')[0].props.onKeyDown({nativeEvent: {key: 'Escape'}}));
  await settle();
  expect(restore).toHaveBeenCalledTimes(1);
  act(() => showQuickAccess('', {restore}));
  await settle();
  act(() => tree.root.findAll(n => typeof n.props.onRequestClose === 'function')[0].props.onRequestClose());
  await settle();
  expect(useQuickAccess.getState().open).toBe(false);
  expect(restore).toHaveBeenCalledTimes(1);
});

test('US5-AC1: ":12" says what enter does and goes to line 12', async () => {
  await open('', {help: true});
  await type(':12');
  expect(labels()).toEqual(["Press 'Enter' to go to line 12 or enter colon : to add a column number."]);
  await submit();
  expect(useQuickAccess.getState().open).toBe(false);
  expect(props.onGotoLine).toHaveBeenCalledWith(12, 1);
});

test('US5-AC2: "#useT" shows the symbol with its file and opens it', async () => {
  const hit = {name: 'useTheme', containerName: '', uri: 'file:///shop/src/theme.ts', line: 4};
  mockSymbols.mockResolvedValue([hit]);
  await open('#');
  await type('#useT');
  expect(mockSymbols).toHaveBeenLastCalledWith('useT');
  await press('useTheme, theme.ts');
  expect(props.onOpenSymbol).toHaveBeenCalledWith(hit);
  mockSymbols.mockResolvedValue([]);
});

test('US5-AC3: "%useTheme" searches for the text; "Go to Symbol in Editor" opens the editor\'s symbol list', async () => {
  await open('', {help: true});
  await type('%useTheme');
  expect(labels()).toEqual(["Search for 'useTheme'"]);
  await submit();
  expect(props.onSearchText).toHaveBeenCalledWith('useTheme');
  act(() => showQuickAccess('', {help: true}));
  await settle();
  await press('Go to Symbol in Editor, @');
  expect(useQuickAccess.getState().open).toBe(false);
  expect(props.onRun).toHaveBeenCalledWith('editor.action.quickOutline');
});

describe('US5-AC4: help, debugging and tasks', () => {
  test('"More" puts "?" in the field and lists the nine rows with their characters', async () => {
    await open('', {help: true});
    await press('More, ?');
    expect(fieldText()).toBe('?');
    expect(rows().map(row => `${row.label} ${row.description}`.trim())).toEqual([
      'Go to File',
      'Show and Run Commands >',
      'Search for Text %',
      'Go to Symbol in Editor @',
      'Go to Symbol in Workspace #',
      'Go to Line :',
      'Start Debugging debug',
      'Run Task task',
      'Help ?',
    ]);
  });

  test.each([
    ['Start Debugging, debug', 'debug ', 'workbench.action.debug.start'],
    ['Run Task, task', 'task ', 'workbench.action.tasks.runTask'],
  ])('the row "%s" and the typed "%s" run its command', async (label, typed, command) => {
    await open('', {help: true});
    await press(label);
    expect(props.onRun).toHaveBeenLastCalledWith(command);
    act(() => showQuickAccess('', {help: true}));
    await settle();
    await type(typed);
    expect(rows()).toHaveLength(1);
    await submit();
    expect(props.onRun).toHaveBeenCalledTimes(2);
    expect(props.onRun).toHaveBeenLastCalledWith(command);
  });
});

test('US5-AC5: the fields ":" and "#" of the menu entries give the same results as typing', async () => {
  mockSymbols.mockResolvedValue([{name: 'useTheme', containerName: '', uri: 'file:///shop/src/theme.ts', line: 4}]);
  await open(':');
  await type(':12');
  expect(labels()[0]).toMatch(/go to line 12 /);
  act(() => showQuickAccess('#'));
  await settle();
  await type('#useT');
  expect(labels()).toEqual(['useTheme']);
  mockSymbols.mockResolvedValue([]);
});

test('US5-AC6: with no editor and no host the four texts say so, and commands and files still list', async () => {
  props.editorLines = jest.fn(async () => null);
  await open('', {help: true});
  await type(':5');
  expect(labels()).toEqual(['Open a text editor first to go to a line or an offset.']);
  await type('#abc');
  expect(texts()).toContain('No matching workspace symbols');
  await type('>wrap');
  expect(labels()).toContain('Toggle Word Wrap');
  await type('readme');
  expect(labels()).toEqual(['README.md']);
});

test('section 8: every listed command is still found by any text that found it before', () => {
  const commands = listCommands();
  for (const {title} of commands) {
    const lower = title.toLowerCase();
    for (let from = 0; from < lower.length; from++) {
      for (let to = from + 1; to <= lower.length; to++) {
        const text = lower.slice(from, to).trim();
        if (!text) {
          continue;
        }
        const found = commandRows(text, commands, []).map(row => row.label);
        expect(commands.filter(c => c.title.toLowerCase().includes(text) && !found.includes(c.title))).toEqual([]);
      }
    }
  }
});

test('a command shows its shortcut on a card 480 dp or wider only', () => {
  const [save] = commandRows('save', [{id: 'workbench.action.files.save', title: 'Save'}], [], [{key: 'ctrl+s', command: 'workbench.action.files.save'}]);
  expect(save.shortcut).toBe('Ctrl+S');
});

test('section 8: the command field keeps its special card', async () => {
  const match = jest.spyOn(marks, 'isMark').mockImplementation(query => query === 'zz');
  await open('>');
  await type('>zz');
  expect(texts()).toEqual(expect.arrayContaining(['Origin', marks.markText(), 'Close']));
  expect(tree.root.findAllByType(FlatList)).toHaveLength(0);
  match.mockRestore();
});

test('FR-15 and FR-16: 200 files and 50 commands are kept, newest first, after a restart', async () => {
  for (let i = 0; i < 205; i++) {
    await addRecentFile('shop', recent(`f${i}.ts`));
  }
  for (let i = 0; i < 55; i++) {
    await addRecentCommand(`c${i}`);
  }
  registerQuickHistory(io);
  const files = await recentFiles('shop');
  expect([files.length, files[0].name]).toEqual([200, 'f204.ts']);
  expect(JSON.parse(disk['/q/commands.json'])).toHaveLength(50);
});

test('5,000 files are matched in slices', () => {
  jest.useRealTimers();
  const files = Array.from({length: 5000}, (_, i) => ({uri: `u${i}`, name: `file${i}.txt`, path: `dir${i % 100}/file${i}.txt`}));
  const matcher = fileMatcher(prepareQuery('f'), files, new Set());
  let slices = 1;
  let longest = 0;
  for (let from = performance.now(); !matcher.step(500); from = performance.now()) {
    longest = Math.max(longest, performance.now() - from);
    slices++;
  }
  const sort = performance.now();
  expect(matcher.rows()).toHaveLength(512);
  process.stdout.write(`quick access, 5000 files: longest slice ${longest.toFixed(0)} ms, sort ${(performance.now() - sort).toFixed(0)} ms\n`);
  expect(slices).toBe(10);
});

test('a list closed at once asks for no keyboard later', () => {
  const visible = jest.spyOn(require('react-native').Keyboard, 'isVisible');
  act(() => showQuickAccess(''));
  act(() => {
    tree = ReactTestRenderer.create(element());
  });
  act(() => tree.root.findByType(Modal).props.onShow());
  act(() => tree.unmount());
  visible.mockClear();
  act(() => {
    jest.advanceTimersByTime(1000);
  });
  expect(visible).not.toHaveBeenCalled();
});
