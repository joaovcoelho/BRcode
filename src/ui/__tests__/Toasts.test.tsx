/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import { ToastStack } from '../shell/ToastStack';
import { addToast, dismissToast, STATUS_TOAST_MS, useToasts } from '../shell/useToasts';

afterEach(() => jest.useRealTimers());

test('a toast is added at the end', () => {
  expect(addToast(['a'], 'b')).toEqual(['a', 'b']);
});

test('the same text is not added twice and moves to the newest slot', () => {
  expect(addToast(['a', 'b'], 'a')).toEqual(['b', 'a']);
});

test('a fourth toast drops the oldest', () => {
  expect(addToast(['a', 'b', 'c'], 'd')).toEqual(['b', 'c', 'd']);
});

test('dismiss removes only that toast', () => {
  expect(dismissToast(['a', 'b'], 'a')).toEqual(['b']);
});

function renderToasts() {
  jest.useFakeTimers();
  const api = {} as ReturnType<typeof useToasts>;
  function Probe() {
    Object.assign(api, useToasts());
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  const say = (text: string) => ReactTestRenderer.act(() => api.setStatus(text));
  const wait = (ms: number) => ReactTestRenderer.act(() => jest.advanceTimersByTime(ms));
  return { api, say, wait };
}

test('a toast expires after the toast time and only that toast', () => {
  const { api, say, wait } = renderToasts();
  say('first');
  wait(STATUS_TOAST_MS - 1000);
  say('second');
  wait(1000);
  expect(api.toasts).toEqual(['second']);
  wait(STATUS_TOAST_MS);
  expect(api.toasts).toEqual([]);
});

test('the same text again restarts its timer', () => {
  const { api, say, wait } = renderToasts();
  say('Saved');
  wait(STATUS_TOAST_MS - 1000);
  say('Saved');
  wait(STATUS_TOAST_MS - 1000);
  expect(api.toasts).toEqual(['Saved']);
  wait(1000);
  expect(api.toasts).toEqual([]);
});

test('an empty status clears every toast', () => {
  const { api, say } = renderToasts();
  say('a');
  say('b');
  say('');
  expect(api.toasts).toEqual([]);
});

test('tapping a toast dismisses it and keeps the others', () => {
  const onDismiss = jest.fn();
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<ToastStack toasts={['Disabling X', 'Disabled X']} onDismiss={onDismiss} />);
  });
  const first = tree.root.findAllByProps({ accessibilityLabel: 'Dismiss: Disabling X' })[0];
  expect(first.props.accessibilityRole).toBe('button');
  expect(tree.root.findAllByProps({ accessibilityLabel: 'Dismiss: Disabled X' }).length).toBeGreaterThan(0);
  const newest = tree.root.findAllByProps({ testID: 'status-toast' });
  expect(newest.length).toBeGreaterThan(0);
  expect(newest.every((n) => n.props.children === 'Disabled X')).toBe(true);
  ReactTestRenderer.act(() => first.props.onPress());
  expect(onDismiss).toHaveBeenCalledWith('Disabling X');
});
