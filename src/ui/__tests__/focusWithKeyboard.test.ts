/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Keyboard} from 'react-native';
import {focusWithKeyboard} from '../overlays/SafeModal';

const listeners: Record<string, () => void> = {};
const field = {current: {focus: jest.fn(), blur: jest.fn()}};
const start = () => focusWithKeyboard(field as unknown as Parameters<typeof focusWithKeyboard>[0]);

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, listener: () => void) => {
    listeners[name] = listener;
    return {remove: () => delete listeners[name]};
  }) as unknown as typeof Keyboard.addListener);
  // What React Native says while the keyboard of the dialog before this one closes.
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
});
afterEach(() => jest.useRealTimers());

test('asks again when the keyboard seen was the one of the dialog before', () => {
  start();
  jest.advanceTimersByTime(499);
  listeners.keyboardDidHide();
  jest.advanceTimersByTime(1);
  expect(field.current.blur).toHaveBeenCalledTimes(1);
  expect(field.current.focus).toHaveBeenCalledTimes(2);
});

test('asks a last time when the keyboard hides after the second request', () => {
  start();
  jest.advanceTimersByTime(300);
  listeners.keyboardDidShow();
  jest.advanceTimersByTime(300);
  listeners.keyboardDidHide();
  jest.advanceTimersByTime(400);
  expect(field.current.focus).toHaveBeenCalledTimes(2);
});

test('leaves a keyboard that came alone, and stops listening', () => {
  start();
  jest.advanceTimersByTime(200);
  listeners.keyboardDidShow();
  jest.advanceTimersByTime(2000);
  expect(field.current.focus).toHaveBeenCalledTimes(1);
  expect(field.current.blur).not.toHaveBeenCalled();
  expect(listeners).toEqual({});
});

test('a dialog that closes at once asks for nothing', () => {
  start()();
  jest.advanceTimersByTime(2000);
  expect(field.current.focus).not.toHaveBeenCalled();
  expect(listeners).toEqual({});
});
