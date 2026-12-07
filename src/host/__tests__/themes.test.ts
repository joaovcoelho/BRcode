/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  chromeTokens,
  COLOR_THEME_IDS,
  contrastRatio,
  DARK_TOKENS,
  DEFAULT_COLOR_THEME,
  isLightTheme,
  LIGHT_COLOR_THEME,
  LIGHT_TOKENS,
  resolveColorTheme,
} from '../themes';

test('default chrome tokens stay VS Code dark until a theme says otherwise', () => {
  expect(DEFAULT_COLOR_THEME).toBe('Default Dark Modern');
  expect(DARK_TOKENS).toEqual(
    expect.objectContaining({
      bg: '#1e1e1e',
      accent: '#007acc',
      sidebar: '#252526',
      activity: '#333333',
      status: '#007acc',
    }),
  );
  expect(chromeTokens()).toBe(DARK_TOKENS);
  expect(chromeTokens('Default Dark Modern')).toBe(DARK_TOKENS);
  expect(chromeTokens('Default Dark+')).toBe(DARK_TOKENS);
  expect(chromeTokens('unknown')).toBe(DARK_TOKENS);
});

test('light themes resolve to the light token set, which has the same keys as the dark one', () => {
  expect(chromeTokens('Default Light Modern')).toBe(LIGHT_TOKENS);
  expect(chromeTokens('Default Light+')).toBe(LIGHT_TOKENS);
  expect(Object.keys(LIGHT_TOKENS).sort()).toEqual(Object.keys(DARK_TOKENS).sort());
  expect(LIGHT_TOKENS.bg).not.toBe(DARK_TOKENS.bg);
  expect(LIGHT_TOKENS.sidebar).toBe('#F8F8F8');
});

describe('resolveColorTheme', () => {
  test('auto detect follows the OS scheme and ignores the configured theme', () => {
    expect(resolveColorTheme(true, 'light', 'Default Dark+')).toBe('Default Light Modern');
    expect(resolveColorTheme(true, 'dark', 'Default Dark+')).toBe('Default Dark Modern');
    expect(resolveColorTheme(true, null, 'Default Dark+')).toBe('Default Dark Modern');
  });

  test('auto detect with a light OS scheme and a configured light theme both give the light tokens', () => {
    expect(chromeTokens(resolveColorTheme(true, 'light', 'Default Dark+'))).toBe(LIGHT_TOKENS);
    expect(chromeTokens(resolveColorTheme(false, 'dark', 'Default Light Modern'))).toBe(LIGHT_TOKENS);
    expect(chromeTokens(resolveColorTheme(true, 'dark', 'Default Light Modern'))).toBe(DARK_TOKENS);
  });

  test('auto detect off applies workbench.colorTheme whatever the OS says', () => {
    expect(resolveColorTheme(false, 'light', 'Default Dark+')).toBe('Default Dark+');
    expect(resolveColorTheme(false, 'dark', 'Default Dark+')).toBe('Default Dark+');
  });

  test('both resolver outputs are listed themes', () => {
    expect(COLOR_THEME_IDS).toEqual(expect.arrayContaining([DEFAULT_COLOR_THEME, LIGHT_COLOR_THEME]));
  });
});

test('isLightTheme is true only for the light themes', () => {
  expect(isLightTheme('Default Light Modern')).toBe(true);
  expect(isLightTheme('Default Dark Modern')).toBe(false);
  expect(isLightTheme()).toBe(false);
});

test('light text and status tokens meet 3:1 against their backgrounds; error and added meet 4.5:1 on white', () => {
  expect(contrastRatio(LIGHT_TOKENS.statusFg, LIGHT_TOKENS.status)).toBeGreaterThan(7);
  expect(contrastRatio(LIGHT_TOKENS.error, LIGHT_TOKENS.bg)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(LIGHT_TOKENS.added, LIGHT_TOKENS.bg)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(LIGHT_TOKENS.guide, LIGHT_TOKENS.sidebar)).toBeGreaterThan(1.2);
});

describe('contrastRatio', () => {
  test('black on white is 21 and a colour on itself is 1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#007acc', '#007acc')).toBe(1);
  });

  test('is symmetric, accepts #rgb and #rrggbbaa and ignores the alpha', () => {
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#3B3B3B', '#F8F8F8')).toBeCloseTo(contrastRatio('#F8F8F8', '#3B3B3B'), 10);
    expect(contrastRatio('#00000080', '#ffffff')).toBeCloseTo(21, 5);
  });

  test('a value that is not a hex colour has no contrast', () => {
    expect(contrastRatio('red', '#ffffff')).toBe(0);
    expect(contrastRatio('rgb(0,0,0)', '#ffffff')).toBe(0);
    expect(contrastRatio('#12345', '#ffffff')).toBe(0);
  });
});
