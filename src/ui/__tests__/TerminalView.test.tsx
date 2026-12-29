/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Appearance, StyleSheet} from 'react-native';
import {Commands} from '../../../specs/BRTerminalViewNativeComponent';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/pty', () => ({resize: jest.fn(() => Promise.resolve())}));
jest.mock('../../host/configuration', () => ({getConfiguration: jest.fn(), onConfigurationChange: () => () => undefined}));
jest.mock('../../host/workspace', () => ({getWorkspaceIdentity: jest.fn()}));
jest.mock('../../host/mirror', () => ({syncPosix: jest.fn()}));
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: {showKeyboard: jest.fn(), hideKeyboard: jest.fn()}}));
jest.mock('../../host/files', () => ({FileError: class extends Error {}}));

import {getConfiguration} from '../../host/configuration';
import {resize} from '../../host/pty';
import {refreshChrome} from '../shell/useChrome';
import {TerminalView} from '../TerminalView';
import * as keyboard from '../keyboard/controller';
import {createTermBind, nativeTerminal, onPanelMetrics} from '../terminal';

const config = getConfiguration as jest.Mock;

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

beforeEach(() => jest.clearAllMocks());

test('line mode renders the text; a native session id renders BRTerminalView bound to it', () => {
  const line = render(<TerminalView text="$ ls" />);
  expect(line.root.findByProps({testID: 'term-text'}).props.children).toBe('$ ls');

  const onCtrlUsed = jest.fn();
  const native = render(
    <TerminalView text="ignored" nativeSessionId="s1" ctrlArmed onCtrlUsed={onCtrlUsed} />,
  );
  const host = native.root.findByProps({testID: 'term-native'});
  expect(host.props.sessionId).toBe('s1');
  expect(host.props.ctrlArmed).toBe(true);
  expect(host.props.editable).toBe(true);
  host.props.onCtrlUsed();
  expect(onCtrlUsed).toHaveBeenCalledTimes(1);
  expect(native.root.findAllByProps({testID: 'term-text'})).toHaveLength(0);
});

test('the native terminal gets openOn from the setting and its open request shows the keyboard', () => {
  const host = () => render(<TerminalView text="" nativeSessionId="s1" />).root.findByProps({testID: 'term-native'});
  config.mockReturnValue(undefined);
  expect(host().props.openOn).toBe('doubleTap');
  config.mockImplementation((key: string) => (key === 'brcode.keyboard.openOn' ? 'singleTap' : undefined));
  expect(host().props.openOn).toBe('singleTap');
  const shown = jest.spyOn(keyboard, 'show').mockImplementation(() => {});
  host().props.onOpenKeyboard();
  expect(shown).toHaveBeenCalledTimes(1);
  // The open request also marks the terminal focused, in case its focus event was lost.
  expect(keyboard.getKeyboardState().surface).toBe('terminal');
  shown.mockRestore();
});

test('in double-tap mode the open gesture closes a keyboard that is up', () => {
  config.mockReturnValue(undefined);
  const hidden = jest.spyOn(keyboard, 'hide').mockImplementation(() => {});
  const state = jest.spyOn(keyboard, 'getKeyboardState').mockReturnValue({surface: 'terminal', visible: true, modifiers: {ctrl: 'off', alt: 'off', shift: 'off'}});
  render(<TerminalView text="" nativeSessionId="s1" />).root.findByProps({testID: 'term-native'}).props.onOpenKeyboard();
  expect(hidden).toHaveBeenCalledTimes(1);
  hidden.mockRestore();
  state.mockRestore();
});

test('a native single tap that left the keyboard down asks for the tap hint at its window y', () => {
  const hint = jest.spyOn(keyboard, 'showTapHint').mockImplementation(() => {});
  render(<TerminalView text="" nativeSessionId="s1" />).root.findByProps({testID: 'term-native'}).props.onTapHint({nativeEvent: {y: 50}});
  expect(hint).toHaveBeenCalledWith('terminal', 50);
  expect(keyboard.getKeyboardState().surface).toBe('terminal');
  hint.mockRestore();
});

test("the native terminal gets the theme's colours", () => {
  const background = () => {
    ReactTestRenderer.act(() => refreshChrome());
    return render(<TerminalView text="" nativeSessionId="s1" />).root.findByProps({testID: 'term-native'}).props.palette.split(',')[1];
  };
  config.mockImplementation((key: string) => (key === 'window.autoDetectColorScheme' ? true : undefined));
  const scheme = jest.spyOn(Appearance, 'getColorScheme');
  scheme.mockReturnValue('dark');
  expect(background()).toBe('#191a1b');
  scheme.mockReturnValue('light');
  expect(background()).toBe('#fafafd');
  scheme.mockRestore();
});

test('the line-mode font follows terminal.integrated.fontSize and window.zoomLevel', () => {
  const fontOf = () => {
    ReactTestRenderer.act(() => refreshChrome());
    const style = render(<TerminalView text="$" />).root.findByProps({testID: 'term-text'}).props.style;
    return StyleSheet.flatten(style).fontSize;
  };
  const settings: {[key: string]: unknown} = {};
  config.mockImplementation((key: string) => settings[key]);
  expect(fontOf()).toBe(13);
  settings['terminal.integrated.fontSize'] = 20;
  expect(fontOf()).toBe(20);
  settings['terminal.integrated.fontSize'] = 2;
  expect(fontOf()).toBe(6);
  settings['terminal.integrated.fontSize'] = 20;
  settings['window.zoomLevel'] = 1;
  expect(fontOf()).toBe(24);
});

test('the terminal font is read from the user scope, so a contributed default does not replace the line-mode size', () => {
  config.mockImplementation((key: string, scope?: string) =>
    key === 'terminal.integrated.fontSize' && scope !== 'user' ? 14 : undefined,
  );
  ReactTestRenderer.act(() => refreshChrome());
  const style = render(<TerminalView text="$" />).root.findByProps({testID: 'term-text'}).props.style;
  expect(StyleSheet.flatten(style).fontSize).toBe(13);
});

test('the renderer setting defaults to native; native skips the JS resize estimate', async () => {
  config.mockReturnValue(undefined);
  expect(nativeTerminal()).toBe(true);
  config.mockImplementation(() => {
    throw new Error('no services');
  });
  expect(nativeTerminal()).toBe(true);

  const bind = {...createTermBind(), mode: 'pty' as const, session: {id: 's1', title: 'sh', cwd: '/'}};
  config.mockReturnValue('native');
  expect(nativeTerminal()).toBe(true);
  await onPanelMetrics(bind, 640, 160);
  expect(resize).not.toHaveBeenCalled();

  config.mockReturnValue('line');
  await onPanelMetrics(bind, 640, 160);
  expect(resize).toHaveBeenCalledWith('s1', 80, 10);
  expect(config).toHaveBeenCalledWith('brcode.terminal.renderer');
});

test('the focused native terminal receives a bar key as a sendKey command', () => {
  const sendKey = jest.spyOn(Commands, 'sendKey').mockImplementation(() => {});
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<TerminalView text="" nativeSessionId="s1" />, {createNodeMock: () => ({})});
  });
  tree.root.findByProps({testID: 'term-native'}).props.onFocusChange({nativeEvent: {focused: true}});
  keyboard.getTarget()!({key: 'ArrowUp', mods: []});
  expect(sendKey).toHaveBeenCalledWith(expect.anything(), 19, 0);
  ReactTestRenderer.act(() => tree.unmount());
  sendKey.mockRestore();
});

test('in double-tap mode the open gesture opens a hidden keyboard', () => {
  config.mockReturnValue(undefined);
  const shown = jest.spyOn(keyboard, 'show').mockImplementation(() => {});
  const hidden = jest.spyOn(keyboard, 'hide').mockImplementation(() => {});
  render(<TerminalView text="" nativeSessionId="s1" />).root.findByProps({testID: 'term-native'}).props.onOpenKeyboard();
  expect(shown).toHaveBeenCalledTimes(1);
  expect(hidden).not.toHaveBeenCalled();
  shown.mockRestore();
  hidden.mockRestore();
});

test.each([[true, 1], [false, 0]])('a new tab takes over an open keyboard: visible %s', (visible, times) => {
  config.mockReturnValue(undefined);
  const spies = [
    jest.spyOn(keyboard, 'getKeyboardState').mockReturnValue({surface: 'terminal', visible, modifiers: {ctrl: 'off', alt: 'off', shift: 'off'}}),
    jest.spyOn(keyboard, 'show').mockImplementation(() => {}),
    jest.spyOn(Commands, 'focus').mockImplementation(() => {}),
  ];
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<TerminalView text="" nativeSessionId="s2" />, {createNodeMock: () => ({})});
  });
  expect(keyboard.show).toHaveBeenCalledTimes(times);
  expect(Commands.focus).toHaveBeenCalledTimes(times);
  ReactTestRenderer.act(() => tree.unmount());
  spies.forEach(spy => spy.mockRestore());
});
