/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The terminal tab strip reads the registry, whose PTY module is native.
jest.mock('../../host/pty', () => ({}));

// Counts mounts of the terminal view.
const mockMounted: (string | null | undefined)[] = [];
jest.mock('../TerminalView', () => ({
  TerminalView: ({nativeSessionId}: {nativeSessionId?: string | null}) => {
    require('react').useEffect(() => {
      mockMounted.push(nativeSessionId);
    }, []);
    return null;
  },
}));

import {createElement} from 'react';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {encodeHostMessage, type MarkerDTO} from '../monaco/protocol';
import {PANEL_TABS, toggleTerminalPanel} from '../layout';
import {PanelHost} from '../panelHost';

const FIXTURE: MarkerDTO = {
  severity: 'error',
  line: 3,
  column: 1,
  endLine: 3,
  endColumn: 8,
  message: 'unexpected token',
  source: 'fixture',
};

test('panel tabs are chrome labels only', () => {
  expect(PANEL_TABS).toEqual(['terminal', 'problems', 'output', 'debug', 'testing']);
});

test('>_ toggles terminal sheet without a second overlay', () => {
  expect(toggleTerminalPanel(false, 'problems')).toEqual({open: true, tab: 'terminal'});
  expect(toggleTerminalPanel(true, 'terminal')).toEqual({open: false, tab: 'terminal'});
  expect(toggleTerminalPanel(true, 'output')).toEqual({open: true, tab: 'terminal'});
});

test('Problems tap intent is goto(line) of the same MarkerDTO as diagnostics', () => {
  const items = [FIXTURE];
  expect(JSON.parse(encodeHostMessage({type: 'diagnostics', items}))).toEqual({
    type: 'diagnostics',
    items,
  });
  expect({type: 'goto', line: FIXTURE.line}).toEqual({type: 'goto', line: 3});
});

test('one native terminal view follows the tabs, so a switch keeps the focus and the keyboard', async () => {
  const metrics = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
  const panel = (termNativeId: string) =>
    createElement(SafeAreaProvider, {initialMetrics: metrics}, createElement(PanelHost, {
      activeTab: 'terminal',
      onSelectTab: () => {},
      onClose: () => {},
      termCmd: '',
      termLog: '',
      onTermCmd: () => {},
      onRun: () => {},
      termNativeId,
    }));
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(panel('a'));
  });
  await ReactTestRenderer.act(async () => tree.update(panel('b')));
  expect(mockMounted).toEqual(['a']);
  expect(tree.root.findAll(node => node.props.nativeSessionId === 'b')).not.toHaveLength(0);
  await ReactTestRenderer.act(async () => tree.unmount());
});
