/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef, useState} from 'react';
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
import {create, get, hide, kill, list, show} from '../../host/terminals';
import type {PanelTabId} from '../panelHost';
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
  return <TerminalTabs onNew={() => terminal.panelProps.onNewTerminal?.()} />;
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
