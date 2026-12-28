/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {AccessibilityInfo, Animated, AppState} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {useTreeLines} from '../useTreeLines';

let mockSetting: string | undefined;
jest.mock('../../host/configuration', () => ({getConfiguration: () => mockSetting, onConfigurationChange: () => () => {}}));

const fades: Array<{to: number; ms: number}> = [];
let background: (state: string) => void;

beforeEach(() => {
  jest.useFakeTimers();
  mockSetting = undefined;
  fades.length = 0;
  jest.spyOn(Animated, 'timing').mockImplementation(
    (value, {toValue, duration}) =>
      ({
        start: () => {
          fades.push({to: toValue as number, ms: duration!});
          (value as Animated.Value).setValue(toValue as number);
        },
      }) as never,
  );
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, on) => {
    background = on as typeof background;
    return {remove: () => {}} as never;
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function mount() {
  let api!: ReturnType<typeof useTreeLines>;
  function Probe() {
    api = useTreeLines();
    return null;
  }
  await ReactTestRenderer.act(async () => {
    ReactTestRenderer.create(<Probe />);
  });
  const touch = api.touch as Record<string, () => void>;
  const others = () => (api.lines.others as unknown as {__getValue(): number}).__getValue();
  return {lines: api.lines, touch, others, wait: (ms: number) => jest.advanceTimersByTime(ms)};
}

test('US3-AC3: a finger shows the lines, and they fade 1.5 s after it leaves', async () => {
  const {touch, others, wait} = await mount();
  expect(others()).toBe(0);
  touch.onTouchStart();
  expect(others()).toBe(1);
  wait(5000);
  touch.onTouchEnd();
  wait(1499);
  expect(others()).toBe(1);
  wait(1);
  expect(others()).toBe(0);
  expect(fades).toEqual([{to: 1, ms: 100}, {to: 0, ms: 100}]);
});

test('US3-AC3: a new touch within that time keeps them', async () => {
  const {touch, others, wait} = await mount();
  touch.onTouchStart();
  touch.onTouchEnd();
  wait(1000);
  touch.onTouchStart();
  wait(2000);
  expect(others()).toBe(1);
});

test('US3-AC2: a scroll that cancels the touch keeps them until the list stops', async () => {
  const {touch, others, wait} = await mount();
  touch.onTouchStart();
  touch.onScrollBeginDrag();
  touch.onTouchCancel();
  wait(3000);
  touch.onScrollEndDrag();
  touch.onMomentumScrollBegin();
  wait(3000);
  expect(others()).toBe(1);
  touch.onMomentumScrollEnd();
  wait(1500);
  expect(others()).toBe(0);
});

test('US3-AC6: another app on the screen puts them back to rest at once', async () => {
  const {touch, others} = await mount();
  touch.onTouchStart();
  background('background');
  expect(others()).toBe(0);
});

test('FR-9: with "Remove animations" they come and go without a fade', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const {touch, wait} = await mount();
  touch.onTouchStart();
  touch.onTouchEnd();
  wait(1500);
  expect(fades.map(f => f.ms)).toEqual([0, 0]);
});

test('US3-AC5: "always" shows every line at rest and with a finger down; "none" is passed on', async () => {
  mockSetting = 'always';
  const always = await mount();
  expect([always.lines.mode, always.others()]).toEqual(['always', 1]);
  always.touch.onTouchStart();
  always.touch.onTouchEnd();
  always.wait(2000);
  expect(always.others()).toBe(1);
  mockSetting = 'none';
  expect((await mount()).lines.mode).toBe('none');
});
