/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const mockNative = {showKeyboard: jest.fn(), hideKeyboard: jest.fn(), registerWebview: jest.fn(), unregisterWebview: jest.fn()};
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: mockNative}));
let mockInset = 0;
jest.mock('../layout', () => ({useKeyboardInset: () => mockInset}));
const mockCommands: Record<string, {title: string; run: () => Promise<unknown>}> = {};
jest.mock('../../core/commands', () => ({
  contributeCommand: (cmd: {id: string; title: string}, run: () => Promise<unknown>) => {
    mockCommands[cmd.id] = {title: cmd.title, run};
  },
}));

import {
  TOGGLE_KEYBOARD_COMMAND_ID,
  clearFocus,
  contributeToggleCommand,
  getKeyboardState,
  setFocus,
  subscribe,
  toggle,
  useKeyboardVisibility,
} from '../keyboard/controller';
import {WEBVIEW_FOCUS_JS, parseWebviewFocus} from '../monaco/protocol';

beforeEach(() => {
  clearFocus(getKeyboardState().surface);
  jest.clearAllMocks();
});

test('a terminal focus sets the surface, and an editor focus replaces it', () => {
  const seen: string[] = [];
  const unsubscribe = subscribe(() => seen.push(getKeyboardState().surface));
  setFocus('terminal');
  setFocus('editor');
  // The terminal's blur arrives late.
  clearFocus('terminal');
  unsubscribe();
  expect(seen).toEqual(['terminal', 'editor']);
});

test('a blur of the focused surface sets none', () => {
  jest.useFakeTimers();
  setFocus('webview');
  clearFocus('webview');
  jest.advanceTimersByTime(200);
  expect(getKeyboardState().surface).toBe('none');
  jest.useRealTimers();
});

test('moving the focus between surfaces never passes through none, so the bar does not blink', () => {
  jest.useFakeTimers();
  setFocus('terminal');
  const seen: string[] = [];
  const unsubscribe = subscribe(() => seen.push(getKeyboardState().surface));
  clearFocus('terminal');
  jest.advanceTimersByTime(50);
  setFocus('editor');
  jest.advanceTimersByTime(500);
  unsubscribe();
  expect(seen).toEqual(['editor']);
  jest.useRealTimers();
});

test('toggle with the keyboard hidden calls the surface opener and showKeyboard once', () => {
  const open = jest.fn();
  setFocus('editor', open);
  toggle();
  expect(open).toHaveBeenCalledTimes(1);
  expect(mockNative.showKeyboard).toHaveBeenCalledTimes(1);
  expect(mockNative.hideKeyboard).not.toHaveBeenCalled();
});

test('toggle with the keyboard shown hides it and shows nothing', () => {
  function Visibility() {
    useKeyboardVisibility();
    return null;
  }
  let root!: ReactTestRenderer.ReactTestRenderer;
  mockInset = 300;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(React.createElement(Visibility));
  });
  const open = jest.fn();
  setFocus('editor', open);
  toggle();
  expect(mockNative.hideKeyboard).toHaveBeenCalledTimes(1);
  expect(mockNative.showKeyboard).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  mockInset = 0;
  ReactTestRenderer.act(() => root.update(React.createElement(Visibility)));
  expect(getKeyboardState().visible).toBe(false);
});

test('the Toggle Keyboard command toggles', async () => {
  contributeToggleCommand();
  const command = mockCommands[TOGGLE_KEYBOARD_COMMAND_ID];
  expect(TOGGLE_KEYBOARD_COMMAND_ID).toBe('brcode.keyboard.toggle');
  expect(command.title).toBe('Toggle Keyboard');
  await command.run();
  expect(mockNative.showKeyboard).toHaveBeenCalledTimes(1);
});

test('the webview script reports focus and a blur that leaves the page', () => {
  const posted: string[] = [];
  const on: Record<string, (e: object) => void> = {};
  require('vm').runInNewContext(WEBVIEW_FOCUS_JS, {
    window: {ReactNativeWebView: {postMessage: (m: string) => posted.push(m)}},
    document: {addEventListener: (type: string, fn: (e: object) => void) => (on[type] = fn)},
  });
  on.focusin({});
  on.focusout({relatedTarget: {}});
  on.focusout({relatedTarget: null});
  expect(posted.map(parseWebviewFocus)).toEqual([true, false]);
  expect(parseWebviewFocus('{"type":"init"}')).toBeNull();
  expect(parseWebviewFocus('plain')).toBeNull();
  expect(parseWebviewFocus('null')).toBeNull();
});

test('mounting the native terminal sends no show request; its focus event moves the surface', () => {
  jest.isolateModules(() => {
    jest.doMock('../shell/useChrome', () => ({useChrome: () => ({themeId: '', tokens: {}, z: (n: number) => n, terminalFontSize: 13})}));
    jest.doMock('../../host/themes', () => ({isLightTheme: () => false}));
    // One React instance for the component and the renderer.
    jest.doMock('react', () => React);
    const {TerminalView} = require('../TerminalView') as typeof import('../TerminalView');
    const controller = require('../keyboard/controller') as typeof import('../keyboard/controller');
    let root!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(React.createElement(TerminalView, {text: '', nativeSessionId: 's1'}));
    });
    expect(mockNative.showKeyboard).not.toHaveBeenCalled();
    const host = root.root.findByProps({testID: 'term-native'});
    host.props.onFocusChange({nativeEvent: {focused: true}});
    expect(controller.getKeyboardState().surface).toBe('terminal');
    jest.useFakeTimers();
    ReactTestRenderer.act(() => root.unmount());
    jest.advanceTimersByTime(200);
    expect(controller.getKeyboardState().surface).toBe('none');
    jest.useRealTimers();
  });
});
