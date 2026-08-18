/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export const TREE_COLLAPSE_BELOW = 56;
export const TREE_MIN = 72;
export const TREE_DEFAULT = 120;

export function clampTreeWidth(start: number, dx: number, max: number): number {
  const next = start + dx;
  if (next < TREE_COLLAPSE_BELOW) {
    return 0;
  }
  const ceiling = Math.max(TREE_MIN, max);
  return Math.min(ceiling, Math.max(TREE_MIN, next));
}
