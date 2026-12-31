/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {expectHouse} from '../testing/expectHouse';
import {StyleSheet, Text, TextInput} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {Pressable} from '../Pressable';
import {ConfirmDialog, NameDialog, VsixDialog, type NameKind} from '../shell/Dialogs';

jest.mock('../LicensesView', () => ({LicensesView: () => null}));

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
let tree: ReactTestRenderer.ReactTestRenderer;

afterEach(() => ReactTestRenderer.act(() => tree.unmount()));

function render(el: React.ReactElement) {
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={METRICS}>{el}</SafeAreaProvider>);
  });
  return tree.root;
}

const nameDialog = (kind: NameKind, onOk = jest.fn()) => (
  <NameDialog kind={kind} value="a" onValue={jest.fn()} onClose={jest.fn()} onOk={onOk} />
);

test.each([
  [nameDialog('file'), ['Cancel', 'OK']],
  [<ConfirmDialog request={{title: 't', message: 'm', onDelete: jest.fn()}} onClose={jest.fn()} />, ['Cancel', 'Delete']],
  [<VsixDialog visible error="" path="" onPath={jest.fn()} onClose={jest.fn()} onInstall={jest.fn()} />, ['Cancel', 'Install']],
])('US4-AC2: the dialog buttons are the house button (%#)', (el, buttons) => {
  render(el);
  buttons.forEach(label => expectHouse(tree, label));
});

test('Enter in the name dialog runs the same handler as OK', () => {
  const onOk = jest.fn();
  const input = render(nameDialog('file', onOk)).findByType(TextInput);
  expect(input.props.returnKeyType).toBe('done');
  ReactTestRenderer.act(() => input.props.onSubmitEditing());
  expect(onOk).toHaveBeenCalledTimes(1);
});

test.each([
  [nameDialog('file'), 'File name'],
  [nameDialog('folder'), 'Folder name'],
  [nameDialog('rename'), 'New name'],
  [<VsixDialog visible error="" path="" onPath={jest.fn()} onClose={jest.fn()} onInstall={jest.fn()} />, 'VSIX path'],
])('the dialog input is labelled (%#)', (el, label) => {
  expect(render(el).findByType(TextInput).props.accessibilityLabel).toBe(label);
});

test.each([
  ['Delete', 1],
  ['Cancel', 0],
])('the confirm dialog shows its texts; %s closes it and deletes %i time(s)', (button, deletes) => {
  const onDelete = jest.fn();
  const onClose = jest.fn();
  const root = render(<ConfirmDialog request={{title: 'Delete folder?', message: 'zdev and its contents will be removed.', onDelete}} onClose={onClose} />);
  const texts = root.findAllByType(Text).map((t) => t.props.children);
  expect(texts).toEqual(expect.arrayContaining(['Delete folder?', 'zdev and its contents will be removed.']));
  const target = root.findAllByType(Pressable).find((p) => p.props.accessibilityLabel === button)!;
  ReactTestRenderer.act(() => target.props.onPress());
  expect(onDelete).toHaveBeenCalledTimes(deletes);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test.each([
  ['File name', nameDialog('file')],
])('US1-AC8: the "%s" field has the outline and hint colour of Dark 2026', (label, el) => {
  const field = render(el).findByType(TextInput);
  expect(field.props.accessibilityLabel).toBe(label);
  expect(field.props.placeholderTextColor).toBe('#8c8c8c');
  expect(StyleSheet.flatten(field.props.style)).toMatchObject({borderWidth: 1, borderColor: '#8c8c8c'});
});
