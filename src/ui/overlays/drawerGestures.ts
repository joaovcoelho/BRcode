/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {SIDEBAR_LANDSCAPE_MAX_FRACTION, SIDEBAR_PORTRAIT_FRACTION} from '../layout';

export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_FRACTION = 0.6;
export const HANDLE_STEP_FRACTION = 0.05;
export const SASH_GUTTER = 12;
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

type WidthClamp = (px: number, windowWidth: number) => number;

function clampBetween(px: number, windowWidth: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(px) || !Number.isFinite(windowWidth) || windowWidth <= 0) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(px)));
}

export function clampDrawerWidth(px: number, windowWidth: number): number {
  return clampBetween(
    px,
    windowWidth,
    Math.floor(windowWidth * DRAWER_MIN_FRACTION),
    Math.floor(windowWidth * DRAWER_MAX_FRACTION),
    Math.floor(windowWidth * SIDEBAR_PORTRAIT_FRACTION) || 0,
  );
}

/** One accessibility increment (+1) or decrement (-1) of the drawer width, clamped like a drag. */
export function stepDrawerWidth(width: number, direction: 1 | -1, windowWidth: number): number {
  return clampDrawerWidth(width + direction * windowWidth * DRAWER_STEP_FRACTION, windowWidth);
}

/** Code-mode sidebar: at least 200 dp, at most 60% of the window. */
export function clampSidebarWidth(px: number, windowWidth: number): number {
  return clampBetween(
    px,
    windowWidth,
    SIDEBAR_MIN_WIDTH,
    Math.floor(windowWidth * SIDEBAR_MAX_FRACTION),
    Math.floor(windowWidth * SIDEBAR_LANDSCAPE_MAX_FRACTION) || 0,
  );
}

/** Adjustable-handle step: 5% of the window width per increment or decrement. */
export function stepWidth(current: number, windowWidth: number, direction: 1 | -1, clamp: WidthClamp): number {
  return clamp(current + direction * Math.round(windowWidth * HANDLE_STEP_FRACTION), windowWidth);
}

type WidthMemory = {fraction: number};

function recall(memory: WidthMemory, clamp: WidthClamp, windowWidth: number): number {
  return clamp(windowWidth * memory.fraction, windowWidth);
}

function remember(memory: WidthMemory, clamp: WidthClamp, px: number, windowWidth: number): void {
  if (windowWidth > 0) {
    memory.fraction = clamp(px, windowWidth) / windowWidth;
  }
}

const drawerMemory: WidthMemory = {fraction: SIDEBAR_PORTRAIT_FRACTION};
const sidebarMemory: WidthMemory = {fraction: SIDEBAR_LANDSCAPE_MAX_FRACTION};

export const sessionDrawerWidth = (windowWidth: number) => recall(drawerMemory, clampDrawerWidth, windowWidth);
export const rememberDrawerWidth = (px: number, windowWidth: number) =>
  remember(drawerMemory, clampDrawerWidth, px, windowWidth);
export const sessionSidebarWidth = (windowWidth: number) => recall(sidebarMemory, clampSidebarWidth, windowWidth);
export const rememberSidebarWidth = (px: number, windowWidth: number) =>
  remember(sidebarMemory, clampSidebarWidth, px, windowWidth);
