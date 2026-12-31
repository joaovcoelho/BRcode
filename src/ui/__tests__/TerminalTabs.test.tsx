/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/pty', () => ({
  spawn: jest.fn(),
  write: jest.fn(),
  read: jest.fn(),
  resize: jest.fn(),
  kill: jest.fn(),
}));
jest.mock('../../host/workspace', () => ({getWorkspaceIdentity: () => ({posixRoot: '/w'})}));
jest.mock('../../host/mirror', () => ({syncPosix: jest.fn(() => Promise.resolve({}))}));
jest.mock('../../host/configuration', () => ({
  getConfiguration: () => undefined,
  onConfigurationChange: () => () => {},
}));

import * as pty from '../../host/pty';
import {create, get, hide, kill, list, rename, setActive, show, terminalRequest} from '../../host/terminals';
import type {PanelTabId} from '../layout';
import {TerminalTabs, useTerminalPanelRequests} from '../shell/TerminalTabs';
import {useTerminal} from '../shell/useTerminal';

const act = ReactTestRenderer.act;
const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
const spawn = pty.spawn as jest.Mock;
const nativeKill = pty.kill as jest.Mock;

let panel: {open: boolean; tab: PanelTabId};
let trees: ReactTestRenderer.ReactTestRenderer[] = [];
// The hidden list opens under its button, which is measured first.
const nativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;

function Harness({startOpen}: {startOpen: boolean}) {
  const [open, setOpen] = useState(startOpen);
  const [tab, setTab] = useState<PanelTabId>(startOpen ? 'terminal' : 'output');
  panel = {open, tab};
  const height = useRef({height: 300});
  const terminal = useTerminal({
    width: 400,
    panelHeight: 300,
    panelHeightRef: height,
    panelOpen: open,
    panelTab: tab,
    workspaceUri: 'brcode-saf:/w',
    probe: async () => ({stdout: ''}),
    setStatus: () => {},
    setError: () => {},
  });
  useTerminalPanelRequests(tab, setOpen, setTab);
  return <TerminalTabs open={open} onNew={() => terminal.panelProps.onNewTerminal?.()} />;
}

async function render(startOpen = true) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <Harness startOpen={startOpen} />
      </SafeAreaProvider>,
    );
  });
  trees.push(tree);
  return tree;
}

const find = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(n => n.props.accessibilityLabel === label && n.props.onPress);
const press = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  act(async () => find(tree, label)[0].props.onPress());

beforeEach(() => {
  nativeMethods.measureInWindow.mockImplementation((done: (...r: number[]) => void) => done(30, 40, 100, 36));
  let count = 0;
  spawn.mockReset().mockImplementation(async () => ({id: `p${++count}`, pid: count, title: 'bash', cwd: '/w'}));
  (pty.read as jest.Mock).mockReset().mockResolvedValue({type: 'data', bytes: ''});
  nativeKill.mockReset().mockResolvedValue({type: 'exit', code: 0});
});

afterEach(async () => {
  await act(async () => {
    trees.forEach(tree => tree.unmount());
    await Promise.all(list().map(entry => kill(entry.id)));
  });
  trees = [];
});

test('opening the panel with no session opens one user terminal', async () => {
  const tree = await render();
  expect(list()).toHaveLength(1);
  expect(list()[0]).toMatchObject({active: true, extHostTerminalId: undefined});
  expect(find(tree, 'Terminal tab Terminal 1').length).toBeGreaterThan(0);
});

test('two entries render two tabs; tapping the second sets it active', async () => {
  const a = await create({name: 'one'});
  const b = await create({name: 'two'});
  const tree = await render();
  expect(spawn).toHaveBeenCalledTimes(2);
  expect(find(tree, 'Terminal tab one').length).toBeGreaterThan(0);
  expect(a.active).toBe(true);
  await press(tree, 'Terminal tab two');
  expect(b.active).toBe(true);
  expect(a.active).toBe(false);
});

test('close kills that entry only and selects its neighbour', async () => {
  const a = await create({name: 'one'});
  const b = await create({name: 'two'});
  const tree = await render();
  await press(tree, 'Close terminal one');
  expect(get(a.id)).toBeUndefined();
  expect(b.active).toBe(true);
  expect(nativeKill.mock.calls).toEqual([[a.ptyId]]);
});

test('+ creates a user terminal and selects it', async () => {
  const a = await create({name: 'one'});
  const tree = await render();
  await press(tree, 'New terminal');
  expect(list()).toHaveLength(2);
  expect(list()[1]).toMatchObject({active: true, extHostTerminalId: undefined});
  expect(get(a.id)!.active).toBe(false);
  expect(nativeKill).not.toHaveBeenCalled();
});

test('a hidden entry counts as "1 hidden"; choosing it shows its tab', async () => {
  await create({name: 'one'});
  const secret = await create({name: 'secret', hidden: true});
  const tree = await render();
  expect(find(tree, 'Terminal tab secret')).toHaveLength(0);
  const texts = () => JSON.stringify(tree.toJSON());
  expect(texts()).toContain('["1"," hidden"]');
  await press(tree, 'Hidden terminals');
  await press(tree, 'Show terminal secret');
  expect(secret).toMatchObject({hidden: false, active: true});
  expect(find(tree, 'Terminal tab secret').length).toBeGreaterThan(0);
  expect(find(tree, 'Hidden terminals')).toHaveLength(0);
});

test('a hidden entry can be closed from the list', async () => {
  const secret = await create({name: 'secret', hidden: true});
  const tree = await render(false);
  await press(tree, 'Hidden terminals');
  await press(tree, 'Close terminal secret');
  expect(get(secret.id)).toBeUndefined();
});

test('a show request opens the panel on that tab; hide closes it', async () => {
  const a = await create({name: 'one', hidden: true});
  await render(false);
  await act(async () => show(a.id));
  expect(panel).toEqual({open: true, tab: 'terminal'});
  await act(async () => hide(a.id));
  expect(panel.open).toBe(false);
});

const labelsOfTabs = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(n => n.type === Text && n.props.ellipsizeMode === 'middle');
const styleOf = (tree: ReactTestRenderer.ReactTestRenderer, label: string) => StyleSheet.flatten(find(tree, label)[0].props.style);

test('US1-AC2: long and similar names stay different, on one line, and are spoken in full', async () => {
  const names = ['deploy@production-server-01', 'deploy@production-server-02'];
  for (const name of names) {
    await create({name});
  }
  const tree = await render();
  const shown = labelsOfTabs(tree);
  expect(shown.map(n => n.props.numberOfLines)).toEqual([1, 1]);
  expect(shown[0].props.children).not.toBe(shown[1].props.children);
  expect(shown.map(n => n.props.children.slice(-2))).toEqual(['01', '02']);
  names.forEach(name => expect(styleOf(tree, `Terminal tab ${name}`).maxWidth).toBe(140));
  names.forEach(name => expect(find(tree, `Terminal tab ${name}`).length).toBeGreaterThan(0));
});

test('US1-AC1, US1-AC4: a tab is drawn as an editor tab inside a 48 dp area, in a strip that takes 40 dp', async () => {
  await create({name: 'one'});
  const tree = await render();
  const face = StyleSheet.flatten(tree.root.findAllByProps({testID: 'terminal-tab-face'})[0].props.style);
  expect(face).toMatchObject({top: 6, bottom: 6, borderRadius: 4, borderWidth: StyleSheet.hairlineWidth});
  expect(StyleSheet.flatten(tree.root.findByProps({testID: 'terminal-tabs'}).props.style)).toMatchObject({minHeight: 48, marginVertical: -4});
  for (const label of ['Terminal tab one', 'Close terminal one', 'New terminal']) {
    expect(styleOf(tree, label)).toMatchObject({minHeight: 48, minWidth: 48});
  }
});

test('US1-AC5: closing the last visible terminal leaves "2 hidden" and "+", which still lists them', async () => {
  await create({name: 'Terminal 1'});
  await create({name: 'a', hidden: true});
  await create({name: 'b', hidden: true});
  const tree = await render();
  await press(tree, 'Close terminal Terminal 1');
  expect(list().map(entry => entry.name)).toEqual(['a', 'b']);
  expect(tree.root.findAll(n => n.props.accessibilityRole === 'tab' && n.props.onPress)).toHaveLength(0);
  expect(tree.root.findAllByProps({testID: 'terminal-tab-face'})).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('["2"," hidden"]');
  for (const label of ['Hidden terminals', 'New terminal']) {
    expect(styleOf(tree, label)).toMatchObject({minHeight: 48, minWidth: 48});
  }
  await press(tree, 'Hidden terminals');
  expect(find(tree, 'Show terminal a').length).toBeGreaterThan(0);
  expect(find(tree, 'Show terminal b').length).toBeGreaterThan(0);
});

// Tabs lie side by side, 100 dp each, in a strip of 250 dp.
describe('the strip shows the terminal in use', () => {
  const TAB = 100;
  const BAR = 250;
  const scrollTo = jest.spyOn(ScrollView.prototype as unknown as {scrollTo: (at: {x: number}) => void}, 'scrollTo');
  const PROPS = ['offsetLeft', 'offsetWidth', 'scrollLeft', 'clientWidth', 'scrollWidth'] as const;
  let slid = 0;
  const shownNames = () => list().filter(entry => !entry.hidden).map(entry => entry.name);
  const nameOf = (tab: {props: {children: unknown}}) =>
    (tab.props.children as [unknown, {props: {accessibilityLabel: string}}])[1].props.accessibilityLabel.replace('Terminal tab ', '');

  beforeAll(() => {
    const geometry = (proto: object, props: Record<string, (this: {props: {children: unknown}}) => number>) =>
      Object.entries(props).forEach(([name, get]) => Object.defineProperty(proto, name, {configurable: true, get}));
    geometry(View.prototype, {
      offsetLeft() {
        return shownNames().indexOf(nameOf(this)) * TAB;
      },
      offsetWidth: () => TAB,
    });
    geometry(ScrollView.prototype, {scrollLeft: () => slid, clientWidth: () => BAR, scrollWidth: () => shownNames().length * TAB});
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation(run => {
      run(0);
      return 0;
    });
  });
  afterAll(() => {
    PROPS.forEach(name => {
      delete (View.prototype as unknown as Record<string, unknown>)[name];
      delete (ScrollView.prototype as unknown as Record<string, unknown>)[name];
    });
    jest.mocked(global.requestAnimationFrame).mockRestore();
  });
  beforeEach(() => {
    slid = 0;
  });

  const six = async () => {
    const all = [];
    for (let n = 1; n <= 6; n++) {
      all.push(await create({}));
    }
    return all;
  };
  const moves = () => scrollTo.mock.calls.map(([at]) => at.x);

  test('US2-AC1: a new terminal moves the strip only until its tab shows', async () => {
    await six();
    const tree = await render();
    scrollTo.mockClear();
    await press(tree, 'New terminal');
    expect(moves().at(-1)).toBe(7 * TAB - BAR);
  });

  test('US2-AC2: shown from the hidden list', async () => {
    await six();
    await create({name: 'secret', hidden: true});
    const tree = await render();
    scrollTo.mockClear();
    await press(tree, 'Hidden terminals');
    await press(tree, 'Show terminal secret');
    expect(moves()).toEqual([7 * TAB - BAR]);
  });

  test('US2-AC2: shown by an extension, also when it was already active', async () => {
    const all = await six();
    await render();
    scrollTo.mockClear();
    await act(async () => terminalRequest('show', {id: all[5].id}));
    expect(moves()).toEqual([6 * TAB - BAR]);
    scrollTo.mockClear();
    slid = 0;
    await act(async () => terminalRequest('show', {id: all[5].id}));
    expect(moves()).toEqual([6 * TAB - BAR]);
  });

  test('US2-AC2: the neighbour closed, and no empty space stays after the last tab', async () => {
    const all = await six();
    await act(async () => setActive(all[5].id));
    slid = 6 * TAB - BAR;
    const tree = await render();
    scrollTo.mockClear();
    await press(tree, 'Close terminal Terminal 6');
    expect(all[4].active).toBe(true);
    expect(moves()).toEqual([5 * TAB - BAR]);
  });

  test('US2-AC2: the panel is opened again', async () => {
    const all = await six();
    await act(async () => setActive(all[5].id));
    const tree = await render();
    await act(async () => hide(all[5].id));
    scrollTo.mockClear();
    slid = 0;
    await act(async () => show(all[5].id));
    expect(panel.open).toBe(true);
    expect(moves()).toEqual([6 * TAB - BAR]);
    expect(find(tree, 'Terminal tab Terminal 6').length).toBeGreaterThan(0);
  });

  test('US2-AC3: output, a background rename or a new layout leaves a strip the person moved', async () => {
    const all = await six();
    await create({name: 'seventh'});
    await act(async () => setActive(list()[6].id));
    const tree = await render();
    slid = 0;
    scrollTo.mockClear();
    (pty.read as jest.Mock).mockResolvedValueOnce({type: 'data', bytes: 'hello'});
    await act(async () => void (await new Promise(resolve => setTimeout(resolve, 60))));
    await act(async () => rename(all[0].id, 'renamed'));
    // The keyboard renders the panel again; the strip keeps its width.
    await act(async () => tree.root.findByType(ScrollView).props.onLayout({nativeEvent: {layout: {width: BAR}}}));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
