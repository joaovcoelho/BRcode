/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ScrollView, StyleSheet} from 'react-native';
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
const menu = () => (
  <WorkbenchMenu
    visible
    onClose={noop}
    onSave={noop}
    onNewFile={noop}
    onRename={noop}
    onCopy={noop}
    onDelete={noop}
    onFind={noop}
    onReplace={noop}
    onSearchInFiles={noop}
    onGoToFile={noop}
    onSettings={noop}
    onGoToLine={noop}
    onCloseFolder={noop}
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

  test('menu is a scrollable sheet with a labelled row per action', () => {
    const tree = render(menu());
    expect(style(tree, 'Dismiss menu')).toMatchObject({flex: 1, justifyContent: 'flex-end', padding: 0});
    expect(tree.root.findAllByType(ScrollView)).toHaveLength(1);
    expect(tree.root.findByProps({accessibilityLabel: 'Save'})).toBeTruthy();
  });

  test('palette card sits at the bottom and is capped', () => {
    const tree = render(palette());
    expect(style(tree, 'Dismiss command palette')).toMatchObject({justifyContent: 'flex-end', padding: 0});
    expect(style(tree, 'Command palette')).toMatchObject({maxHeight: '90%', borderBottomLeftRadius: 0});
  });

  test('quick pick card sits at the bottom and is capped', () => {
    const tree = render(pick());
    expect(style(tree, 'Dismiss Ext')).toMatchObject({justifyContent: 'flex-end', padding: 0});
    expect(style(tree, 'Ext')).toMatchObject({maxHeight: '90%', borderBottomLeftRadius: 0});
  });
});

describe('code mode keeps today layout', () => {
  beforeEach(() => {
    mockMode = 'code';
  });

  test('menu stays a top-right popup', () => {
    const tree = render(menu());
    expect(style(tree, 'Dismiss menu')).toMatchObject({justifyContent: 'flex-start', alignItems: 'flex-end', paddingTop: 48});
    expect(tree.root.findAllByType(ScrollView)).toHaveLength(0);
  });

  test('palette stays a top card', () => {
    const tree = render(palette());
    expect(style(tree, 'Dismiss command palette')).toMatchObject({justifyContent: 'flex-start', padding: 16});
    expect(style(tree, 'Command palette').maxHeight).toBeUndefined();
  });

  test('quick pick stays a top card', () => {
    const tree = render(pick());
    expect(style(tree, 'Dismiss Ext')).toMatchObject({justifyContent: 'flex-start', padding: 16});
    expect(style(tree, 'Ext').maxHeight).toBeUndefined();
  });
});
