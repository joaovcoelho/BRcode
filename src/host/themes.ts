/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export type ChromeTokens = {
  bg: string;
  accent: string;
  sidebar: string;
  activity: string;
  status: string;
};

const DARK: ChromeTokens = {
  bg: '#1e1e1e',
  accent: '#007acc',
  sidebar: '#252526',
  activity: '#333333',
  status: '#007acc',
};

// shortcut: the chrome has no light palette, so the light theme keeps dark tokens; add one when the chrome is themeable.
const BY_ID: {[id: string]: ChromeTokens} = {
  'Default Dark Modern': DARK,
  'Default Dark+': DARK,
  'Default Light Modern': DARK,
};

export const DEFAULT_COLOR_THEME = 'Default Dark Modern';
export const LIGHT_COLOR_THEME = 'Default Light Modern';

/** window.autoDetectColorScheme on: the OS scheme picks the theme; off: workbench.colorTheme applies. */
export function resolveColorTheme(
  autoDetect: boolean,
  scheme: 'light' | 'dark' | null | undefined,
  configured: string,
): string {
  if (!autoDetect) {
    return configured;
  }
  return scheme === 'light' ? LIGHT_COLOR_THEME : DEFAULT_COLOR_THEME;
}

export const COLOR_THEME_IDS = Object.keys(BY_ID);

export function chromeTokens(id?: string): ChromeTokens {
  return (id && BY_ID[id]) || DARK;
}
