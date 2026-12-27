/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {isLightTheme} from '../host/themes';

// VS Code's charts.* colours (vs/platform/theme/common/colors/chartsColors.ts) with their editor defaults resolved.
const DARK = ['#3794FF', '#89D185', '#CCA700', '#D18616', '#B180D7', '#F14C4C'];
const LIGHT = ['#1A85FF', '#388A34', '#BF8803', '#D18616', '#652D90', '#E51400'];

/** The n-th category colour for the theme, cycling through blue, green, yellow, orange, purple, red. */
export function chartColor(themeId: string, n: number): string {
  const set = isLightTheme(themeId) ? LIGHT : DARK;
  return set[n % set.length];
}
