/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  claimsHorizontal,
  clampDrawerWidth,
  closesDrawer,
  opensDrawer,
  rememberDrawerWidth,
  sessionDrawerWidth,
} from '../overlays/drawerGestures';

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
