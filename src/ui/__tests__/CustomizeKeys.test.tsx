/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {StyleSheet} from 'react-native';

let mockLayout: unknown;
const mockUpdate = jest.fn(async (..._args: unknown[]) => {});
jest.mock('../../host/configuration', () => ({
  getConfiguration: () => mockLayout,
  updateConfiguration: (...args: unknown[]) => mockUpdate(...args),
  onConfigurationChange: () => () => undefined,
}));
jest.mock('../../host/commands', () => ({listCommands: () => [{id: 'git.refresh', title: 'Git Refresh'}]}));
jest.mock('../../host/app', () => ({haptic: jest.fn()}));
jest.mock('../overlays/SafeModal', () => ({SafeModal: ({children}: {children: unknown}) => children}));

import {toStroke} from '../keyboard/deliver';
import {CustomizeKeys} from '../keyboard/CustomizeKeys';
import {DEFAULT_LAYOUT, validateLayout, type KeyLayout} from '../keyboard/layout';

const {act} = ReactTestRenderer;
let tree: ReactTestRenderer.ReactTestRenderer;
const onClose = jest.fn();
const onOpenSettings = jest.fn();

function open() {
  act(() => {
    tree = ReactTestRenderer.create(<CustomizeKeys onClose={onClose} onOpenSettings={onOpenSettings} />);
  });
}

const find = (label: string) => tree.root.findAllByProps({accessibilityLabel: label});
const press = (label: string) => act(async () => find(label)[0].props.onPress());
const type = (label: string, value: string) => act(() => find(label)[0].props.onChangeText(value));
const disabled = (label: string) => find(label)[0].props.disabled;
const text = () => JSON.stringify(tree.toJSON());

async function saved(): Promise<KeyLayout> {
  await press('Save');
  const [key, value, scope] = mockUpdate.mock.calls[0];
  expect([key, scope]).toEqual(['brcode.extraKeys.layout', 'user']);
  expect(validateLayout(value).error).toBeUndefined();
  return value as KeyLayout;
}

afterEach(() => {
  act(() => tree.unmount());
  jest.clearAllMocks();
  mockLayout = undefined;
});

test('reorder and remove are saved; the default is not changed', async () => {
  open();
  await press('Move down Key Escape, Top row');
  await press('Remove Modifier Alt, Top row');
  const layout = await saved();
  expect(layout.row.map(k => k.id)).toEqual(['keyboard', 'tab', 'escape', 'ctrl', 'more']);
  expect(DEFAULT_LAYOUT.row).toHaveLength(6);
  expect(onClose).toHaveBeenCalled();
});

test('the More and Keyboard keys cannot be removed; a full page takes no key', () => {
  open();
  expect(disabled('Remove More button, Top row')).toBe(true);
  expect(disabled('Remove Keyboard button, Top row')).toBe(true);
  expect(disabled('Add key to Page 1')).toBe(true);
  expect(disabled('Move down Modifier Shift, Page 1')).toBe(true);
});

test('a key moves into the neighbour page; an emptied page goes', async () => {
  mockLayout = {...DEFAULT_LAYOUT, pages: [[DEFAULT_LAYOUT.pages[1][0]], [DEFAULT_LAYOUT.pages[1][1]]]};
  open();
  await press('Move down Text {, Page 1');
  expect((await saved()).pages.map(p => p.map(k => k.value))).toEqual([['{', '}']]);
});

test('a catalog key is added with its id, and with a custom id when the bar has it', async () => {
  open();
  await press('Add key to Top row');
  type('Search keys', 'F5');
  await press('Add Key F5');
  await press('Add key to Top row');
  await press('Add Key Escape');
  expect((await saved()).row.slice(-2).map(k => k.id)).toEqual(['f5', 'custom-1']);
});

test('a new shortcut is stored as Ctrl+Shift+p and sends that chord', async () => {
  open();
  await press('Add key to Top row');
  await press('New');
  await press('Modifier Shift');
  await press('Modifier Ctrl');
  expect(disabled('Add new key')).toBe(true);
  type('Key: one character or a name', 'P');
  await press('Add new key');
  expect(find('Move up Shortcut Ctrl+Shift+P, Top row').length).toBeGreaterThan(0);
  const added = (await saved()).row.at(-1)!;
  expect(added).toEqual({id: 'custom-1', label: 'Ctrl+Shift+P', kind: 'key', value: 'Ctrl+Shift+p'});
  expect(toStroke(added, [])).toEqual({key: 'p', mods: ['ctrl', 'shift']});
});

test('add and remove a page and a More group; add a command and a snippet', async () => {
  open();
  await press('Add page');
  await press('New');
  await press('Kind Command');
  await press('Add command Git Refresh');
  await press('Remove page 1');
  await press('Remove More group 1');
  await press('Add group');
  type('Name of More group 4', 'Mine');
  await press('Add key to More group 4');
  await press('Add Text |');
  await press('Add key to Snippets');
  type('Snippet to type', 'console.log(');
  await press('Add new key');
  const layout = await saved();
  expect(layout.pages).toHaveLength(DEFAULT_LAYOUT.pages.length);
  expect(layout.pages.at(-1)).toEqual([expect.objectContaining({kind: 'command', value: 'git.refresh'})]);
  expect(layout.more.map(g => g.title)).toEqual(['Navigation', 'Chords', 'Editor', 'Mine']);
  expect(layout.more[3].keys.map(k => k.value)).toEqual(['|']);
  expect(layout.snippets.map(k => k.value)).toEqual(['console.log(']);
});

test('Cancel leaves the setting untouched', async () => {
  open();
  await press('Remove Key Tab, Top row');
  await press('Cancel');
  expect(onClose).toHaveBeenCalled();
  expect(mockUpdate).not.toHaveBeenCalled();
});

test('Reset asks first, then removes the setting', async () => {
  open();
  await press('Reset to default');
  expect(mockUpdate).not.toHaveBeenCalled();
  await press('Confirm reset');
  expect(mockUpdate).toHaveBeenCalledWith('brcode.extraKeys.layout', undefined, 'user');
});

test('a broken stored layout shows the notice and edits the default', () => {
  mockLayout = {row: []};
  open();
  expect(text()).toContain('Row 1 needs the More key');
  expect(find('Remove Key Escape, Top row').length).toBeGreaterThan(0);
});

test('a failed write stays open and shows the reason', async () => {
  mockUpdate.mockRejectedValueOnce(new Error('disk full'));
  open();
  await press('Save');
  expect(onClose).not.toHaveBeenCalled();
  expect(text()).toContain('disk full');
});

test('the screen title has the same text colour as the search field', async () => {
  open();
  await press('Add key to Top row');
  const title = tree.root.findAll(n => n.props.children === 'Customize Extra Keys')[0];
  const color = StyleSheet.flatten(title.props.style).color;
  expect(color).toBeDefined();
  expect(color).toBe(StyleSheet.flatten(find('Search keys')[0].props.style).color);
});

test('Edit in settings.json closes the screen and opens the file', async () => {
  open();
  await press('Edit in settings.json');
  expect(onClose).toHaveBeenCalled();
  expect(onOpenSettings).toHaveBeenCalled();
});
