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

import {clearFocus, getKeyboardState, setFocus, showTapHint, TAP_HINT, useKeyboardVisibility} from '../keyboard/controller';
import {dismissHint, parseHintText, showHint} from '../overlays/hint';
import {HintLayer} from '../overlays/HintLayer';
import {Pressable} from '../Pressable';

const {act} = ReactTestRenderer;
const onCommand = jest.fn();
let tree: ReactTestRenderer.ReactTestRenderer;

function Harness() {
  useKeyboardVisibility();
  return <HintLayer onCommand={onCommand} />;
}

const card = () => tree.root.findAll(n => n.props.testID === 'hint' && typeof n.type !== 'string');
const text = () =>
  tree.root
    .findAllByType(Text)
    .map(t => [t.props.children].flat().filter(c => typeof c === 'string').join(''))
    .join(' ');

beforeEach(() => {
  jest.useFakeTimers();
  mockInset = 0;
  onCommand.mockClear();
  act(() => {
    clearFocus(getKeyboardState().surface);
    dismissHint();
    tree = ReactTestRenderer.create(<Harness />);
  });
});

afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

test('hint text splits into plain runs and VS Code-style command links', () => {
  expect(parseHintText('Open [Settings](command:workbench.action.openSettings?%5B%22a.b%22%5D) now')).toEqual([
    {text: 'Open '},
    {text: 'Settings', command: 'workbench.action.openSettings', args: ['a.b']},
    {text: ' now'},
  ]);
  expect(parseHintText('[Go](command:x.y)')).toEqual([{text: 'Go', command: 'x.y', args: undefined}]);
  expect(parseHintText('no links')).toEqual([{text: 'no links'}]);
});

test('a hint shows its message, hides after its time, and has no More without detail', () => {
  act(() => {
    showHint({message: 'Saved offline', y: 300, durationMs: 1000});
  });
  expect(text()).toContain('Saved offline');
  expect(tree.root.findAllByProps({accessibilityLabel: 'Show more'})).toHaveLength(0);
  act(() => jest.advanceTimersByTime(1000));
  expect(card()).toHaveLength(0);
});

test('More reveals the detail; a link runs its command with its args and closes the hint', () => {
  act(() => {
    showHint({message: 'm', more: 'See [Settings](command:workbench.action.openSettings?%5B%22q%22%5D).', y: 300});
  });
  act(() => tree.root.findByProps({accessibilityLabel: 'Show more'}).findByType(Pressable).props.onPress());
  expect(text()).toContain('See');
  // Expanded, it stays past the collapsed timeout.
  act(() => jest.advanceTimersByTime(5000));
  act(() => tree.root.findByProps({accessibilityRole: 'link'}).props.onPress());
  expect(onCommand).toHaveBeenCalledWith('workbench.action.openSettings', ['q']);
  expect(card()).toHaveLength(0);
});

test('keyboard: the first single tap of a focus session shows the hint; the next one does not', () => {
  act(() => setFocus('editor'));
  act(() => showTapHint('editor', 400));
  expect(text()).toContain(TAP_HINT.message);
  expect(parseHintText(TAP_HINT.more).find(p => p.command)).toEqual({
    text: 'Settings',
    command: 'workbench.action.openSettings',
    args: ['brcode.keyboard.openOn'],
  });
  act(() => jest.advanceTimersByTime(4000));
  act(() => showTapHint('editor', 400));
  expect(card()).toHaveLength(0);
});

test('keyboard: focus moving away closes the hint, and coming back starts a new session', () => {
  act(() => setFocus('editor'));
  act(() => showTapHint('editor', 400));
  act(() => setFocus('terminal'));
  expect(card()).toHaveLength(0);
  act(() => showTapHint('terminal', 600));
  expect(card()).toHaveLength(1);
});

test('keyboard: no hint for a surface without the focus, or with the keyboard up; the keyboard closes it', () => {
  act(() => setFocus('terminal'));
  act(() => showTapHint('editor', 400));
  expect(card()).toHaveLength(0);
  act(() => showTapHint('terminal', 400));
  expect(card()).toHaveLength(1);
  mockInset = 300;
  act(() => tree.update(<Harness />));
  expect(card()).toHaveLength(0);
  act(() => setFocus('editor'));
  act(() => showTapHint('editor', 400));
  expect(card()).toHaveLength(0);
});

test('the card sits above a point with room, held by its bottom edge, and below a point near the top', () => {
  const layer = () => tree.root.findAll(n => n.props.pointerEvents === 'box-none' && typeof n.type !== 'string')[0];
  act(() => layer().props.onLayout({nativeEvent: {layout: {height: 800}}}));
  const style = () => Object.assign({}, ...[card()[0].props.style].flat(2).filter(Boolean));
  act(() => {
    showHint({message: 'm', y: 500});
  });
  expect(style()).toMatchObject({bottom: 800 - 500 + 24});
  act(() => {
    showHint({message: 'm', y: 60});
  });
  expect(style()).toMatchObject({top: 60 + 24});
});
