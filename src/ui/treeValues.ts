/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/** VS Code's tree in numbers. Typed here because they come from its CSS and code; treeValues.test.ts compares them with its files. */
export const TREE = {
  indent: 8,
  rowInset: 4,
  rowCorner: 4,
  lineWidth: 1,
  lineFadeMs: 100,
  /** The arrow's or icon's space, and the gap after it. */
  twistie: 16,
  twistieGap: 6,
  /** The arrow sits this far right of the middle of its space. */
  twistieShift: 3,
  /** A file icon starts at the left of that space, where its folder's line is; its size leaves the air between them. */
  textSize: 13,
  iconScale: 1.5,
};
