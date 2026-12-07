/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {SIDEBAR_PORTRAIT_FRACTION} from '../layout';

export const SWIPE_DISTANCE = 40;
export const CLAIM_DISTANCE = 10;
export const EDGE_STRIP_WIDTH = 16;
export const HANDLE_TOUCH_WIDTH = 44;
/** How far the handle's hit area reaches inside the panel; 0 keeps it entirely over the scrim. */
export const HANDLE_INSIDE = 0;
export const DRAWER_STEP_FRACTION = 0.05;
export const DRAWER_MIN_FRACTION = 0.6;
export const DRAWER_MAX_FRACTION = 0.92;

/** Claim the responder only for a clearly horizontal drag, so vertical scrolls stay with their list. */
export function claimsHorizontal(dx: number, dy: number): boolean {
  return Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > CLAIM_DISTANCE;
}

export function opensDrawer(dx: number): boolean {
  return dx > SWIPE_DISTANCE;
}

export function closesDrawer(dx: number): boolean {
  return dx < -SWIPE_DISTANCE;
}

export function clampDrawerWidth(px: number, windowWidth: number): number {
  if (!Number.isFinite(px) || !Number.isFinite(windowWidth) || windowWidth <= 0) {
    return Math.floor(windowWidth * SIDEBAR_PORTRAIT_FRACTION) || 0;
  }
  const min = Math.floor(windowWidth * DRAWER_MIN_FRACTION);
  const max = Math.floor(windowWidth * DRAWER_MAX_FRACTION);
  return Math.min(max, Math.max(min, Math.round(px)));
}

/** One accessibility increment (+1) or decrement (-1) of the drawer width, clamped like a drag. */
export function stepDrawerWidth(width: number, direction: 1 | -1, windowWidth: number): number {
  return clampDrawerWidth(width + direction * windowWidth * DRAWER_STEP_FRACTION, windowWidth);
}

let sessionFraction = SIDEBAR_PORTRAIT_FRACTION;

export function sessionDrawerWidth(windowWidth: number): number {
  return clampDrawerWidth(windowWidth * sessionFraction, windowWidth);
}

export function rememberDrawerWidth(px: number, windowWidth: number): void {
  if (windowWidth > 0) {
    sessionFraction = clampDrawerWidth(px, windowWidth) / windowWidth;
  }
}
