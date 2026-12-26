/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import {Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: {showKeyboard: jest.fn(), hideKeyboard: jest.fn()}}));
let mockInset = 0;
jest.mock('../layout', () => ({...jest.requireActual('../layout'), useKeyboardInset: () => mockInset}));

import {clearFocus, dismissTapHint, getKeyboardState, setFocus, showTapHint, useKeyboardVisibility} from '../keyboard/controller';
import {TapHint} from '../keyboard/TapHint';
import {Pressable} from '../Pressable';

const {act} = ReactTestRenderer;
const onOpenSettings = jest.fn();
let tree: ReactTestRenderer.ReactTestRenderer;

function Harness() {
  useKeyboardVisibility();
  return <TapHint onOpenSettings={onOpenSettings} />;
}

const card = () => tree.root.findAll(n => n.props.testID === 'tap-hint' && typeof n.type !== 'string');
const text = () =>
  tree.root
    .findAllByType(Text)
    .map(t => [t.props.children].flat().filter(c => typeof c === 'string').join(''))
    .join(' ');

beforeEach(() => {
  jest.useFakeTimers();
  mockInset = 0;
  onOpenSettings.mockClear();
  act(() => {
    clearFocus(getKeyboardState().surface);
    dismissTapHint();
    tree = ReactTestRenderer.create(<Harness />);
  });
});

afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

test('the first single tap of a focus session shows the hint; the next tap does not', () => {
  act(() => setFocus('editor'));
  act(() => showTapHint('editor', 400));
  expect(text()).toContain('Tap twice to open the keyboard');
  act(() => jest.advanceTimersByTime(4000));
  expect(card()).toHaveLength(0);
  act(() => showTapHint('editor', 400));
  expect(card()).toHaveLength(0);
});

test('focus on another surface and back starts a new session', () => {
  act(() => setFocus('editor'));
  act(() => showTapHint('editor', 400));
  act(() => jest.advanceTimersByTime(4000));
  act(() => setFocus('terminal'));
  act(() => showTapHint('terminal', 600));
  expect(card()).toHaveLength(1);
});

test('no hint for a surface without the focus, or with the keyboard up', () => {
  act(() => setFocus('terminal'));
  act(() => showTapHint('editor', 400));
  expect(card()).toHaveLength(0);
  mockInset = 300;
  act(() => tree.update(<Harness />));
  act(() => showTapHint('terminal', 400));
  expect(card()).toHaveLength(0);
});

test('More reveals the Settings link, which opens the setting and closes the hint', () => {
  act(() => setFocus('editor'));
  act(() => showTapHint('editor', 400));
  act(() => tree.root.findByProps({accessibilityLabel: 'More about the keyboard tap'}).findByType(Pressable).props.onPress());
  expect(text()).toContain('You can change this in');
  expect(tree.root.findByProps({accessibilityRole: 'link'}).props.children).toBe('Settings');
  // Expanded, it stays past the collapsed timeout.
  act(() => jest.advanceTimersByTime(5000));
  act(() => tree.root.findByProps({accessibilityRole: 'link'}).props.onPress());
  expect(onOpenSettings).toHaveBeenCalledTimes(1);
  expect(card()).toHaveLength(0);
});

test('the keyboard coming up closes the hint', () => {
  act(() => setFocus('editor'));
  act(() => showTapHint('editor', 400));
  mockInset = 300;
  act(() => tree.update(<Harness />));
  expect(card()).toHaveLength(0);
});
