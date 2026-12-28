/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {chartColors} from '../host/themes';

/** The n-th category colour for the theme, cycling through blue, green, yellow, orange, purple, red. */
export function chartColor(themeId: string, n: number): string {
  const set = chartColors(themeId);
  return set[n % set.length];
}
