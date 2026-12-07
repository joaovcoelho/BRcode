/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Dimensions, ScrollView, StyleSheet, Text} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {useExtensionPrompts} from '../../host/quickInput';
import {Palette} from '../overlays/Palette';
import {QuickInput} from '../overlays/QuickInput';
import {WorkbenchMenu} from '../shell/WorkbenchMenu';

let mockMode = 'agent';
jest.mock('../layout/policy', () => ({...jest.requireActual('../layout/policy'), useLayoutMode: () => mockMode}));

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={METRICS}>{el}</SafeAreaProvider>);
  });
  return tree;
}

const style = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  StyleSheet.flatten(tree.root.findByProps({accessibilityLabel: label}).props.style);

const noop = jest.fn();
const CAP = Dimensions.get('window').height * 0.7;
const GROUPS = {
  FILE: ['Rename', 'Copy', 'Delete'],
  SEARCH: ['Replace', 'Search in Files', 'Go to Line'],
  APP: ['Settings', 'Status Bar Items', 'Close folder'],
};
const TILES = ['Save', 'New file', 'Find', 'Go to File'];
const menu = (actions: Record<string, () => void> = {}, onClose = noop) => (
  <WorkbenchMenu
    visible
    onClose={onClose}
    onSave={actions.Save ?? noop}
    onNewFile={actions['New file'] ?? noop}
    onRename={actions.Rename ?? noop}
    onCopy={actions.Copy ?? noop}
    onDelete={actions.Delete ?? noop}
    onFind={actions.Find ?? noop}
    onReplace={actions.Replace ?? noop}
    onSearchInFiles={actions['Search in Files'] ?? noop}
    onGoToFile={actions['Go to File'] ?? noop}
    onSettings={actions.Settings ?? noop}
    onStatusItems={actions['Status Bar Items'] ?? noop}
    onGoToLine={actions['Go to Line'] ?? noop}
    onCloseFolder={actions['Close folder'] ?? noop}
  />
);
const palette = () => <Palette visible query="" onQuery={noop} onClose={noop} onRun={noop} />;
const pick = () => {
  ReactTestRenderer.act(() =>
    useExtensionPrompts.setState({
      prompt: {
        kind: 'pick', id: 1, extensionName: 'Ext', reason: '', back: false, busy: false, enabled: true,
        send: noop, canPickMany: false, items: [{handle: 1, label: 'A'}], selected: [],
      },
    }),
  );
  return <QuickInput />;
};

afterEach(() => ReactTestRenderer.act(() => useExtensionPrompts.setState({prompt: undefined})));

describe('agent mode hangs the overlay from the bottom edge', () => {
  beforeEach(() => {
    mockMode = 'agent';
  });

  test('menu is a scrollable sheet capped at 70% of the window', () => {
    const tree = render(menu());
    expect(style(tree, 'Dismiss menu')).toMatchObject({flex: 1, justifyContent: 'flex-end', padding: 0});
    expect(tree.root.findAllByType(ScrollView)).toHaveLength(1);
    expect(style(tree, 'Menu')).toMatchObject({maxHeight: CAP, borderBottomLeftRadius: 0});
    expect(style(tree, 'Menu').height).toBeUndefined();
  });

  test('palette card sits at the bottom and is capped', () => {
    const tree = render(palette());
    expect(style(tree, 'Dismiss command palette')).toMatchObject({justifyContent: 'flex-end', padding: 0});
    expect(style(tree, 'Command palette')).toMatchObject({maxHeight: CAP, borderBottomLeftRadius: 0});
  });

  test('quick pick card sits at the bottom and is capped', () => {
    const tree = render(pick());
    expect(style(tree, 'Dismiss Ext')).toMatchObject({justifyContent: 'flex-end', padding: 0});
    expect(style(tree, 'Ext')).toMatchObject({maxHeight: CAP, borderBottomLeftRadius: 0});
  });
});

describe('code mode keeps today layout', () => {
  beforeEach(() => {
    mockMode = 'code';
  });

  test('menu stays a top-right popup', () => {
    const tree = render(menu());
    expect(style(tree, 'Dismiss menu')).toMatchObject({justifyContent: 'flex-start', alignItems: 'flex-end', paddingTop: 48});
    expect(tree.root.findAllByType(ScrollView)).toHaveLength(1);
    expect(style(tree, 'Menu').maxHeight).toBe(CAP);
  });

  test('palette stays a top card', () => {
    const tree = render(palette());
    expect(style(tree, 'Dismiss command palette')).toMatchObject({justifyContent: 'flex-start', padding: 16});
    expect(style(tree, 'Command palette').maxHeight).toBe(CAP);
  });

  test('quick pick stays a top card', () => {
    const tree = render(pick());
    expect(style(tree, 'Dismiss Ext')).toMatchObject({justifyContent: 'flex-start', padding: 16});
    expect(style(tree, 'Ext').maxHeight).toBe(CAP);
  });
});

describe('menu content', () => {
  beforeEach(() => {
    mockMode = 'agent';
  });

  test.each(TILES)('tile %s fires its action and closes the menu', label => {
    const action = jest.fn();
    const onClose = jest.fn();
    const tree = render(menu({[label]: action}, onClose));
    ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: label}).props.onPress());
    expect(action).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('tiles are at least 64 dp tall', () => {
    const tree = render(menu());
    TILES.forEach(label => expect(style(tree, label).minHeight).toBeGreaterThanOrEqual(64));
  });

  test.each(Object.entries(GROUPS).flatMap(([title, rows]) => rows.map(row => [title, row])))(
    'group %s row %s fires its action',
    (_title, label) => {
      const action = jest.fn();
      const tree = render(menu({[label]: action}));
      ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: label}).props.onPress());
      expect(action).toHaveBeenCalledTimes(1);
    },
  );

  test('groups render their headers and rows', () => {
    const tree = render(menu());
    const texts = tree.root.findAllByType(Text).map(t => t.props.children);
    Object.entries(GROUPS).forEach(([title, rows]) => {
      expect(texts).toContain(title);
      rows.forEach(label => expect(style(tree, label).minHeight).toBeGreaterThanOrEqual(44));
    });
  });
});
