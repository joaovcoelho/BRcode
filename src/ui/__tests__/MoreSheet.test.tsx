/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const mockNative = {showKeyboard: jest.fn(), hideKeyboard: jest.fn()};
const mockExecute = jest.fn();
let mockLayout: unknown;
let mockKeyboard = 0;
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: mockNative}));
jest.mock('../../host/configuration', () => ({
  getConfiguration: () => mockLayout,
  onConfigurationChange: () => () => undefined,
}));
jest.mock('../../host/commands', () => ({executeCommand: mockExecute}));
jest.mock('../../host/app', () => ({haptic: jest.fn()}));
jest.mock('../layout', () => ({EXTRA_KEYS_HEIGHT: 88, useKeyboardInset: () => mockKeyboard}));
jest.mock('../overlays/SafeModal', () => ({SafeModal: ({children}: {children: unknown}) => children}));
jest.mock('../overlays/sheet', () => ({useSheet: () => ({card: {}})}));

import * as controller from '../keyboard/controller';
import {DEFAULT_LAYOUT} from '../keyboard/layout';
import {MoreSheet} from '../keyboard/MoreSheet';
import {SafeModal} from '../overlays/SafeModal';

const {act} = ReactTestRenderer;
let tree: ReactTestRenderer.ReactTestRenderer;
const send = jest.fn();
const onClose = jest.fn();
const onCustomize = jest.fn();

function Visibility() {
  controller.useKeyboardVisibility();
  return null;
}

const opener = jest.fn();

function open(keyboard = false, surface: controller.Surface = 'webview') {
  mockKeyboard = keyboard ? 300 : 0;
  act(() => {
    controller.setFocus(surface, opener, send);
    ReactTestRenderer.create(<Visibility />);
  });
  act(() => {
    tree = ReactTestRenderer.create(<MoreSheet onClose={onClose} onCustomize={onCustomize} />);
  });
}

const byLabel = (label: string) => tree.root.findAllByProps({accessibilityLabel: label});
const press = (label: string) => act(() => byLabel(label)[0].props.onPress());

beforeEach(() => jest.useFakeTimers());

afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
  jest.clearAllMocks();
  mockLayout = undefined;
});

test('shows every group with its labels', () => {
  open();
  for (const label of ['More key F1', 'More key Page Up', 'More key Ctrl+C', 'Run Save', 'Run Go to Line', 'Customize extra keys']) {
    expect(byLabel(label).length).toBeGreaterThan(0);
  }
});

test('the keyboard hides on open and returns on close only if it was open', () => {
  open(true);
  expect(mockNative.hideKeyboard).toHaveBeenCalledTimes(1);
  press('Dismiss more keys');
  act(() => jest.runAllTimers());
  expect(onClose).toHaveBeenCalled();
  expect(mockNative.showKeyboard).toHaveBeenCalledTimes(1);
});

test('a closed keyboard stays closed, also after Back', () => {
  open();
  act(() => tree.root.findByType(SafeModal).props.onRequestClose());
  act(() => jest.runAllTimers());
  expect(onClose).toHaveBeenCalled();
  expect(mockNative.hideKeyboard).not.toHaveBeenCalled();
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
});

test('F5 goes to the surface that had the focus, even if it blurred under the sheet', () => {
  open();
  act(() => controller.clearFocus('webview'));
  press('More key F5');
  expect(send).toHaveBeenCalledWith({key: 'F5', mods: []});
  expect(onClose).toHaveBeenCalled();
});

test('a chord carries its modifier', () => {
  open();
  press('More key Ctrl+C');
  expect(send).toHaveBeenCalledWith({key: 'c', mods: ['ctrl']});
});

test('Command Palette runs the palette command', () => {
  open();
  press('Run Command Palette');
  expect(mockExecute).toHaveBeenCalledWith('brcode.showPalette');
  expect(onClose).toHaveBeenCalled();
});

test('a user snippet sends its text', () => {
  mockLayout = {...DEFAULT_LAYOUT, snippets: [{id: 's', label: 'Log', kind: 'snippet', value: 'console.log('}]};
  open();
  expect(byLabel('No snippets yet')).toHaveLength(0);
  press('Snippet Log');
  expect(send).toHaveBeenCalledWith({key: 'console.log(', mods: [], text: true});
});

test.each(['No snippets yet', 'Customize extra keys'])('"%s" opens the layout setting', label => {
  open();
  press(label);
  expect(onCustomize).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

test('on the editor the key arrives only after the dialog is gone', () => {
  open(false, 'editor');
  press('More key F2');
  expect(tree.root.findByType(SafeModal).props.visible).toBe(false);
  expect(send).not.toHaveBeenCalled();
  act(() => jest.runAllTimers());
  expect(send).toHaveBeenCalledWith({key: 'F2', mods: []});
  expect(onClose).toHaveBeenCalled();
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
});

test('unmounting cancels the pending key and keyboard restore', () => {
  open(true, 'editor');
  press('More key F2');
  act(() => tree.unmount());
  act(() => jest.runAllTimers());
  expect(send).not.toHaveBeenCalled();
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
});

test.each(['Find', 'Go to Line', 'Command Palette'])('%s keeps the focus it takes: no keyboard restore', name => {
  open(true, 'editor');
  press(`Run ${name}`);
  act(() => jest.runAllTimers());
  expect(onClose).toHaveBeenCalled();
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
});

test('a held modifier and a chord key merge their modifiers', () => {
  open();
  act(() => controller.tapModifier('shift'));
  press('More key Ctrl+C');
  expect(send).toHaveBeenCalledWith({key: 'c', mods: ['shift', 'ctrl']});
});

test('renders the More groups of the layout', () => {
  mockLayout = {...DEFAULT_LAYOUT, more: [{title: 'Mine', keys: [{id: 'c', label: 'Stop', kind: 'key', value: 'Ctrl+c'}]}]};
  open();
  expect(byLabel('More key F1')).toHaveLength(0);
  press('More key Stop');
  expect(send).toHaveBeenCalledWith({key: 'c', mods: ['ctrl']});
});

test('an invalid layout shows one line that opens Customize, without restoring the keyboard', () => {
  mockLayout = 'broken';
  open(true);
  press('Layout invalid, using default. Customize');
  act(() => jest.runAllTimers());
  expect(onCustomize).toHaveBeenCalled();
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
});
