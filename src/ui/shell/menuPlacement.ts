/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/** Where a long press happened: its x, and the top and bottom of the pressed element, in window coordinates. */
export type Anchor = {x: number; top: number; bottom: number};

export const MENU_WIDTH = 220;
export const MENU_ROW = 44;
const MENU_PAD = 4;
const EDGE = 8;

export const menuHeight = (rows: number, row: number = MENU_ROW): number => rows * row + MENU_PAD * 2;

/** Under the anchor; above it when the bottom would leave the screen. Always at least EDGE from each side. */
export function placeMenu(
  anchor: Anchor,
  size: {width: number; height: number},
  screen: {width: number; height: number},
): {left: number; top: number} {
  const left = Math.max(EDGE, Math.min(anchor.x, screen.width - size.width - EDGE));
  const fitsBelow = anchor.bottom + size.height <= screen.height - EDGE;
  const top = fitsBelow ? anchor.bottom : Math.max(EDGE, anchor.top - size.height);
  return {left, top: Math.min(top, Math.max(EDGE, screen.height - size.height - EDGE))};
}
