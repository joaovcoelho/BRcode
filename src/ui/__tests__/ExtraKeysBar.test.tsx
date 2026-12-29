/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import {Keyboard, View} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

const mockNative = {showKeyboard: jest.fn(), hideKeyboard: jest.fn()};
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: mockNative}));
jest.mock('../../host/configuration', () => ({getConfiguration: jest.fn(), onConfigurationChange: () => () => undefined}));
jest.mock('../../host/app', () => ({haptic: jest.fn()}));

import * as controller from '../keyboard/controller';
import {ExtraKeysBar} from '../keyboard/ExtraKeysBar';
import {EXTRA_KEYS_HEIGHT} from '../layout';

const {act} = ReactTestRenderer;
let tree: ReactTestRenderer.ReactTestRenderer;
const send = jest.fn();

function mount(surface: controller.Surface = 'editor') {
  act(() => {
    controller.setFocus(surface, undefined, send);
    tree = ReactTestRenderer.create(<ExtraKeysBar />);
  });
  return tree;
}

const byLabel = (label: string) => tree.root.findAllByProps({accessibilityLabel: label});
const press = (label: string) => act(() => byLabel(label)[0].props.onPress());

beforeEach(() => jest.useFakeTimers());

afterEach(() => {
  act(() => {
    tree?.unmount();
    controller.getKeyboardState().surface !== 'none' && controller.clearFocus(controller.getKeyboardState().surface);
    (['ctrl', 'alt', 'shift'] as const).forEach(m => {
      while (controller.getKeyboardState().modifiers[m] !== 'off') {
        jest.advanceTimersByTime(1000);
        controller.tapModifier(m);
      }
    });
  });
  jest.useRealTimers();
  jest.clearAllMocks();
});

test('two rows of 44 dp keys, labelled from the ids, none of them focusable', () => {
  mount();
  expect(EXTRA_KEYS_HEIGHT).toBe(88);
  for (const label of ['Key Keyboard', 'Key Escape', 'Key Tab', 'Key Ctrl', 'Key Alt', 'Key More', 'Key Nav']) {
    expect(byLabel(label)[0].props.focusable).toBe(false);
  }
  for (const label of ['Key Left', 'Key Down', 'Key Up', 'Key Right', 'Key Shift', 'Key Open brace', 'Key Tilde']) {
    expect(byLabel(label).length).toBeGreaterThan(0);
  }
  press('Key Open brace');
  press('Key Escape');
  expect(send.mock.calls).toEqual([[{key: '{', mods: [], text: true}], [{key: 'Escape', mods: []}]]);
});

test.each([
  ['editor', true, true],
  ['terminal', true, true],
  ['webview', false, true],
  ['input', false, true],
  ['none', false, false],
] as const)('%s: shown with the keyboard hidden %s, shown %s', (surface, hidden, shown) => {
  const listeners: Record<string, (e: unknown) => void> = {};
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, fn: (e: unknown) => void) => {
    listeners[name] = fn;
    return {remove: jest.fn()};
  }) as never);
  function Visibility() {
    controller.useKeyboardVisibility();
    return null;
  }
  mount(surface);
  let probe!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    probe = ReactTestRenderer.create(<Visibility />);
  });
  expect(tree.toJSON() !== null).toBe(hidden);
  act(() => listeners.keyboardDidShow({endCoordinates: {height: 300}}));
  expect(tree.toJSON() !== null).toBe(shown);
  act(() => listeners.keyboardDidHide({}));
  act(() => probe.unmount());
  jest.restoreAllMocks();
});

test('one tap arms a modifier for one key; a second tap inside 300 ms locks; a tap on locked releases', () => {
  mount();
  press('Key Ctrl');
  expect(byLabel('Key Ctrl, armed').length).toBeGreaterThan(0);
  press('Key Tab');
  press('Key Tab');
  expect(send.mock.calls.map(c => c[0].mods)).toEqual([['ctrl'], []]);
  expect(byLabel('Key Ctrl').length).toBeGreaterThan(0);

  press('Key Ctrl');
  act(() => jest.advanceTimersByTime(299));
  press('Key Ctrl, armed');
  press('Key Tab');
  press('Key Tab');
  expect(send.mock.calls.slice(2).map(c => c[0].mods)).toEqual([['ctrl'], ['ctrl']]);
  expect(tree.root.findAllByProps({testID: 'locked-ctrl'}).length).toBeGreaterThan(0);
  press('Key Ctrl, locked');
  expect(byLabel('Key Ctrl').length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({testID: 'locked-ctrl'})).toHaveLength(0);

  press('Key Ctrl');
  act(() => jest.advanceTimersByTime(301));
  press('Key Ctrl, armed');
  expect(controller.getKeyboardState().modifiers.ctrl).toBe('off');
});

test('the Lock accessibility action locks a modifier', () => {
  mount();
  const alt = byLabel('Key Alt')[0];
  expect(alt.props.accessibilityActions).toEqual([{name: 'lock', label: 'Lock'}]);
  act(() => alt.props.onAccessibilityAction({nativeEvent: {actionName: 'lock'}}));
  expect(byLabel('Key Alt, locked').length).toBeGreaterThan(0);
});

describe('navigation key', () => {
  const nav = () => tree.root.findAllByType(View).find(v => v.props.accessibilityLabel === 'Key Nav')!;
  const at = (pageX: number, pageY = 0) => ({nativeEvent: {pageX, pageY}});
  const keys = () => send.mock.calls.map(c => c[0].key);

  test('claims the touch and keeps it', () => {
    mount();
    expect(nav().props.onStartShouldSetResponder()).toBe(true);
    expect(nav().props.onResponderTerminationRequest()).toBe(false);
  });

  test('a 40 dp drag right repeats Right arrows only, until release', () => {
    mount();
    act(() => nav().props.onResponderGrant(at(0)));
    act(() => nav().props.onResponderMove(at(40, 10)));
    expect(keys()).toEqual(['ArrowRight']);
    // 200 - (40 - 8) * 4 = 72 ms
    act(() => jest.advanceTimersByTime(72 * 3));
    expect(keys()).toEqual(Array(4).fill('ArrowRight'));
    act(() => nav().props.onResponderRelease(at(40)));
    act(() => jest.advanceTimersByTime(1000));
    expect(keys()).toHaveLength(4);
  });

  test('the dominant axis wins and the repeat never drops under 40 ms', () => {
    mount();
    act(() => nav().props.onResponderGrant(at(0)));
    act(() => nav().props.onResponderMove(at(20, -500)));
    act(() => jest.advanceTimersByTime(400));
    expect(keys()).toEqual(Array(11).fill('ArrowUp'));
    act(() => nav().props.onResponderTerminate(at(0)));
  });

  test('a 5 dp wobble and a tap send nothing', () => {
    mount();
    act(() => nav().props.onResponderGrant(at(0)));
    act(() => nav().props.onResponderMove(at(5, 3)));
    act(() => jest.advanceTimersByTime(1000));
    act(() => nav().props.onResponderRelease(at(5)));
    expect(send).not.toHaveBeenCalled();
  });
});

test('the bar takes its colours from user settings and falls back on invalid values', () => {
  const config = require('../../host/configuration').getConfiguration as jest.Mock;
  const bg = () => [tree.root.findByProps({testID: 'extra-keys'}).props.style].flat().find(s => s && s.backgroundColor)?.backgroundColor;
  config.mockImplementation((key: string) => ({'brcode.extraKeys.background': '#102030', 'brcode.extraKeys.foreground': 'green'})[key]);
  mount();
  expect(bg()).toBe('#102030');
  const label = tree.root.findAllByType(require('react-native').Text).find(t => t.props.children === 'Esc');
  expect([label!.props.style].flat().find(s => s && s.color)?.color).toBe('#9cf29c');
  config.mockImplementation(() => undefined);
  act(() => tree.update(<ExtraKeysBar />));
  expect(bg()).toBe('#0f1f14');
});

test('a user-made key is announced by its label', () => {
  const config = require('../../host/configuration').getConfiguration as jest.Mock;
  const {DEFAULT_LAYOUT} = require('../keyboard/layout');
  const custom = {id: 'custom-1', label: 'Palette', kind: 'key', value: 'Ctrl+Shift+p'};
  config.mockImplementation((key: string) =>
    key === 'brcode.extraKeys.layout' ? {...DEFAULT_LAYOUT, row: [...DEFAULT_LAYOUT.row, custom]} : undefined,
  );
  mount();
  expect(byLabel('Key Palette')).not.toHaveLength(0);
  config.mockImplementation(() => undefined);
});
