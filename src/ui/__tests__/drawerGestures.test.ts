/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  claimsHorizontal,
  clampDrawerWidth,
  clampSplitFirst,
  closesDrawer,
  opensDrawer,
  rememberDrawerWidth,
  sessionDrawerWidth,
  SPLIT_GAP,
  splitFirstWidth,
  splitFractionFor,
  stepWidth,
} from '../overlays/drawerGestures';

describe('split handle', () => {
  test('each group keeps at least 240 dp', () => {
    expect(clampSplitFirst(10, 1000)).toBe(240);
    expect(clampSplitFirst(900, 1000)).toBe(1000 - SPLIT_GAP - 240);
    expect(clampSplitFirst(500, 1000)).toBe(500);
    expect(clampSplitFirst(NaN, 1000)).toBe(478);
  });

  test('a window too narrow for two groups splits evenly', () => {
    expect(clampSplitFirst(100, 500)).toBe(228);
    expect(clampSplitFirst(400, 500)).toBe(228);
  });

  test('the fraction is group 0 over the width left after the gap, and round-trips', () => {
    expect(splitFractionFor(478, 1000)).toBe(0.5);
    expect(splitFirstWidth(0.5, 1000)).toBe(478);
    expect(splitFirstWidth(0.01, 1000)).toBe(240);
    expect(splitFirstWidth(0.99, 1000)).toBe(1000 - SPLIT_GAP - 240);
    expect(splitFractionFor(5, 1000)).toBeCloseTo(240 / 956);
  });

  test('an adjustable step moves the divider 5% of the width and stays clamped', () => {
    expect(stepWidth(478, 1000, 1, clampSplitFirst)).toBe(528);
    expect(stepWidth(478, 1000, -1, clampSplitFirst)).toBe(428);
    expect(stepWidth(250, 1000, -1, clampSplitFirst)).toBe(240);
  });
});

test('claimsHorizontal claims only a clearly horizontal drag', () => {
  expect(claimsHorizontal(11, 0)).toBe(true);
  expect(claimsHorizontal(-11, 5)).toBe(true);
  expect(claimsHorizontal(10, 0)).toBe(false);
  expect(claimsHorizontal(30, 30)).toBe(false);
  expect(claimsHorizontal(12, 40)).toBe(false);
  expect(claimsHorizontal(0, 50)).toBe(false);
});

test('open needs a rightward drag over 40 dp, close a leftward one', () => {
  expect(opensDrawer(41)).toBe(true);
  expect(opensDrawer(40)).toBe(false);
  expect(opensDrawer(-80)).toBe(false);
  expect(closesDrawer(-41)).toBe(true);
  expect(closesDrawer(-40)).toBe(false);
  expect(closesDrawer(80)).toBe(false);
});

test('clampDrawerWidth keeps the width between 60% and 92% of the window', () => {
  expect(clampDrawerWidth(10, 400)).toBe(240);
  expect(clampDrawerWidth(300, 400)).toBe(300);
  expect(clampDrawerWidth(1000, 400)).toBe(368);
  expect(clampDrawerWidth(NaN, 400)).toBe(312);
});

test('the dragged width is remembered as a share of the window for the session', () => {
  expect(sessionDrawerWidth(400)).toBe(312);
  rememberDrawerWidth(1000, 400);
  expect(sessionDrawerWidth(400)).toBe(368);
  expect(sessionDrawerWidth(500)).toBe(460);
  rememberDrawerWidth(312, 400);
});
