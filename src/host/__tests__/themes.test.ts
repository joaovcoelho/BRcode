/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {chromeTokens, COLOR_THEME_IDS, DEFAULT_COLOR_THEME, LIGHT_COLOR_THEME, resolveColorTheme} from '../themes';

test('default chrome tokens stay VS Code dark until a theme says otherwise', () => {
  expect(DEFAULT_COLOR_THEME).toBe('Default Dark Modern');
  const dark = {
    bg: '#1e1e1e',
    accent: '#007acc',
    sidebar: '#252526',
    activity: '#333333',
    status: '#007acc',
  };
  expect(chromeTokens()).toEqual(dark);
  expect(chromeTokens('Default Dark Modern')).toEqual(dark);
  expect(chromeTokens('Default Dark+')).toEqual(dark);
  expect(chromeTokens('unknown')).toEqual(dark);
});

describe('resolveColorTheme', () => {
  test('auto detect follows the OS scheme and ignores the configured theme', () => {
    expect(resolveColorTheme(true, 'light', 'Default Dark+')).toBe('Default Light Modern');
    expect(resolveColorTheme(true, 'dark', 'Default Dark+')).toBe('Default Dark Modern');
    expect(resolveColorTheme(true, null, 'Default Dark+')).toBe('Default Dark Modern');
  });

  test('auto detect off applies workbench.colorTheme whatever the OS says', () => {
    expect(resolveColorTheme(false, 'light', 'Default Dark+')).toBe('Default Dark+');
    expect(resolveColorTheme(false, 'dark', 'Default Dark+')).toBe('Default Dark+');
  });

  test('both resolver outputs are listed themes', () => {
    expect(COLOR_THEME_IDS).toEqual(expect.arrayContaining([DEFAULT_COLOR_THEME, LIGHT_COLOR_THEME]));
  });
});
