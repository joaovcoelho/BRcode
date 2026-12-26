/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockValues: {[key: string]: unknown} = {};
const mockUpdate = jest.fn((_key: string, _value: unknown, _scope: string) => Promise.resolve());
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => mockValues[key],
  updateConfiguration: (key: string, value: unknown, scope: string) => mockUpdate(key, value, scope),
  onConfigurationChange: () => () => undefined,
}));

import {Switch, TextInput} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {filterSettings, SettingsView} from '../SettingsView';
import {Pressable} from '../Pressable';

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};

const handlers = {
  onClose: jest.fn(),
  onOpenLicenses: jest.fn(),
  onCheckUpdates: jest.fn(),
  onEditSettingsJson: jest.fn(),
};

function render() {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <SettingsView visible {...handlers} />
      </SafeAreaProvider>,
    );
  });
  return tree;
}

const byLabel = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(n => n.type !== Pressable && n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');

beforeEach(() => {
  mockUpdate.mockClear();
  Object.keys(mockValues).forEach(key => delete mockValues[key]);
  Object.assign(mockValues, {
    'editor.fontSize': 14,
    'files.autoSave': 'afterDelay',
    'window.autoDetectColorScheme': true,
  });
});

test('search filters rows by title or id', () => {
  const tree = render();
  expect(byLabel(tree, 'Increase editor.fontSize')).toHaveLength(1);
  expect(tree.root.findAllByType(Switch)).toHaveLength(2);

  const search = tree.root.findByProps({accessibilityLabel: 'Search settings'});
  ReactTestRenderer.act(() => search.props.onChangeText('auto save'));
  expect(byLabel(tree, 'files.autoSave: off')).toHaveLength(1);
  expect(byLabel(tree, 'Increase editor.fontSize')).toHaveLength(0);

  ReactTestRenderer.act(() => search.props.onChangeText('tab size'));
  expect(byLabel(tree, 'Increase editor.tabSize')).toHaveLength(0);
  expect(byLabel(tree, 'editor.tabSize: 4')).toHaveLength(1);
  expect(byLabel(tree, 'files.autoSave: off')).toHaveLength(0);
});

test('the zoom and terminal font rows are listed and rendered', () => {
  expect(filterSettings('terminal.integrated')).toHaveLength(1);
  expect(filterSettings('zoom')).toHaveLength(1);
  const tree = render();
  expect(byLabel(tree, 'Increase window.zoomLevel')).toHaveLength(1);
  expect(byLabel(tree, 'Increase terminal.integrated.fontSize')).toHaveLength(1);
  expect(filterSettings('autosave')).toHaveLength(1);
  expect(filterSettings('auto save')).toHaveLength(1);
});

test('the stepper writes editor.fontSize to the user scope, clamped to 6..40', async () => {
  const tree = render();
  await ReactTestRenderer.act(async () => byLabel(tree, 'Increase editor.fontSize')[0].props.onPress());
  expect(mockUpdate).toHaveBeenLastCalledWith('editor.fontSize', 15, 'user');

  mockValues['editor.fontSize'] = 6;
  const again = render();
  await ReactTestRenderer.act(async () => byLabel(again, 'Decrease editor.fontSize')[0].props.onPress());
  expect(mockUpdate).toHaveBeenLastCalledWith('editor.fontSize', 6, 'user');
});

test('choosing a files.autoSave option writes it', async () => {
  const tree = render();
  await ReactTestRenderer.act(async () => byLabel(tree, 'files.autoSave: onFocusChange')[0].props.onPress());
  expect(mockUpdate).toHaveBeenLastCalledWith('files.autoSave', 'onFocusChange', 'user');
});

test('a switch writes its boolean and the font family input writes its text', async () => {
  const tree = render();
  const autoDetect = tree.root.findByProps({accessibilityLabel: 'window.autoDetectColorScheme'});
  await ReactTestRenderer.act(async () => autoDetect.props.onValueChange(false));
  expect(mockUpdate).toHaveBeenLastCalledWith('window.autoDetectColorScheme', false, 'user');

  const family = tree.root.findAllByType(TextInput).find(i => i.props.accessibilityLabel === 'editor.fontFamily')!;
  await ReactTestRenderer.act(async () => family.props.onEndEditing({nativeEvent: {text: 'Fira Code'}}));
  expect(mockUpdate).toHaveBeenLastCalledWith('editor.fontFamily', 'Fira Code', 'user');
});

test('a text row writes only a changed value, and an empty one removes the key', async () => {
  mockValues['editor.fontFamily'] = 'Fira Code';
  const tree = render();
  const family = () => tree.root.findAllByType(TextInput).find(i => i.props.accessibilityLabel === 'editor.fontFamily')!;
  mockUpdate.mockClear();
  await ReactTestRenderer.act(async () => family().props.onEndEditing({nativeEvent: {text: 'Fira Code'}}));
  expect(mockUpdate).not.toHaveBeenCalled();
  await ReactTestRenderer.act(async () => family().props.onEndEditing({nativeEvent: {text: ''}}));
  expect(mockUpdate).toHaveBeenCalledWith('editor.fontFamily', undefined, 'user');
});

test('the back control and the About entries call their handlers', () => {
  const tree = render();
  byLabel(tree, 'Close settings')[0].props.onPress();
  byLabel(tree, 'Edit in settings.json')[0].props.onPress();
  byLabel(tree, 'Open-source licenses')[0].props.onPress();
  byLabel(tree, 'Check for updates')[0].props.onPress();
  expect(handlers.onEditSettingsJson).toHaveBeenCalled();
  expect(handlers.onOpenLicenses).toHaveBeenCalled();
  expect(handlers.onCheckUpdates).toHaveBeenCalled();
  expect(handlers.onClose).toHaveBeenCalledTimes(3);
});

test('the keyboard dropdown lists both gestures and writes the chosen value', async () => {
  const tree = render();
  for (const [label, value] of [['Single tap', 'singleTap'], ['Double tap', 'doubleTap']]) {
    await ReactTestRenderer.act(async () => byLabel(tree, 'brcode.keyboard.openOn: Double tap')[0].props.onPress());
    expect(byLabel(tree, 'Double tap')).toHaveLength(1);
    expect(byLabel(tree, 'Single tap')).toHaveLength(1);
    await ReactTestRenderer.act(async () => byLabel(tree, label)[0].props.onPress());
    expect(mockUpdate).toHaveBeenLastCalledWith('brcode.keyboard.openOn', value, 'user');
    expect(byLabel(tree, label)).toHaveLength(0);
  }
});

test('an initial query from a link filters the page to that setting', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <SettingsView visible initialQuery="brcode.keyboard.openOn" {...handlers} />
      </SafeAreaProvider>,
    );
  });
  expect(tree.root.findAllByType(TextInput)[0].props.value).toBe('brcode.keyboard.openOn');
  expect(filterSettings('brcode.keyboard.openOn').map(row => row.title)).toEqual(['Open keyboard with']);
});

test("a link's filter is cleared when the page closes; a plain reopen shows every setting", () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  const page = (visible: boolean, initialQuery?: string) => (
    <SafeAreaProvider initialMetrics={METRICS}>
      <SettingsView visible={visible} initialQuery={initialQuery} {...handlers} />
    </SafeAreaProvider>
  );
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(page(true, 'brcode.keyboard.openOn'));
  });
  ReactTestRenderer.act(() => tree.update(page(false, 'brcode.keyboard.openOn')));
  ReactTestRenderer.act(() => tree.update(page(true, '')));
  expect(tree.root.findAllByType(TextInput)[0].props.value).toBe('');
});
