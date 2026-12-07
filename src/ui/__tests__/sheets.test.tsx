/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Dimensions, StyleSheet} from 'react-native';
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

describe('title bar menu tray', () => {
  const run = jest.fn();
  const anchor = {x: 300, y: 10, width: 36, height: 44};
  const menu = (has: (id: string) => boolean = () => true, onClose = noop) => (
    <WorkbenchMenu
      anchor={anchor}
      onClose={onClose}
      commands={{has, run, checked: id => (id === 'editor.action.toggleWordWrap' ? true : undefined), enabled: () => true}}
    />
  );
  const press = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
    ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: label}).props.onPress());

  beforeEach(() => jest.clearAllMocks());

  test.each(['agent', 'code'])('in %s mode it hangs under the button, right-aligned, not from the screen bottom', mode => {
    mockMode = mode;
    const tree = render(menu());
    expect(style(tree, 'Menu')).toMatchObject({position: 'absolute', top: 54, left: 336 - 260});
  });

  test('lists the VS Code menu bar menus in order, folded', () => {
    const tree = render(menu());
    const heads = tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('menubar-'));
    expect(heads.map(n => n.props.accessibilityLabel)).toEqual(['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal', 'Help']);
    expect(tree.root.findAll(n => n.props.accessibilityLabel === 'Word Wrap')).toHaveLength(0);
  });

  test('a menu unfolds its rows; a row runs its command id and closes the tray', () => {
    const onClose = jest.fn();
    const tree = render(menu(undefined, onClose));
    press(tree, 'View');
    expect(tree.root.findByProps({accessibilityLabel: 'View'}).props.accessibilityState).toEqual({expanded: true});
    expect(tree.root.findByProps({accessibilityLabel: 'Word Wrap'}).props.accessibilityState).toMatchObject({checked: true});
    press(tree, 'Zoom In');
    expect(run).toHaveBeenCalledWith('workbench.action.zoomIn');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('unfolded rows hang from the heading on a tree line: ticks on every row, the last one ends it', () => {
    const tree = render(menu(id => id === 'undo' || id === 'redo' || id === 'actions.find'));
    press(tree, 'Edit');
    const hostIn = (label: string, id: string) =>
      tree.root.findByProps({accessibilityLabel: label}).findAll(n => typeof n.type === 'string' && n.props.testID === id);
    ['Undo', 'Redo', 'Find'].forEach(label => expect(hostIn(label, 'guide-tick')).toHaveLength(1));
    expect(StyleSheet.flatten(hostIn('Undo', 'indent-guide')[0].props.style).bottom).toBe(0);
    expect(StyleSheet.flatten(hostIn('Find', 'indent-guide')[0].props.style).bottom).toBe('50%');
  });

  test('commands BRcode lacks are left out, and so are menus they empty', () => {
    const tree = render(menu(id => id === 'workbench.action.files.save'));
    const heads = tree.root.findAll(n => typeof n.type === 'string' && typeof n.props.testID === 'string' && n.props.testID.startsWith('menubar-'));
    expect(heads.map(n => n.props.accessibilityLabel)).toEqual(['File']);
    press(tree, 'File');
    expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityLabel === 'Save')).toHaveLength(1);
    expect(tree.root.findAll(n => n.props.accessibilityLabel === 'Close Editor')).toHaveLength(0);
  });
});
