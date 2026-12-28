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
  statusFg: string;
  titleBar: string;
  border: string;
  fg: string;
  icon: string;
  iconMuted: string;
  placeholder: string;
  error: string;
  tabBar: string;
  tabInactive: string;
  tabActive: string;
  tabBorder: string;
  tabFg: string;
  menuBg: string;
  menuFg: string;
  menuTile: string;
  fgMuted: string;
  fgSoft: string;
  fgDim: string;
  handle: string;
  grip: string;
  guide: string;
  card: string;
  inputBg: string;
  fieldBg: string;
  buttonBg: string;
  buttonFg: string;
  primaryBg: string;
  bannerBg: string;
  errorBg: string;
  errorChip: string;
  warnChip: string;
  warn: string;
  added: string;
  link: string;
  separator: string;
  outline: string;
  hover: string;
  scrim: string;
  ripple: string;
  chipBorder: string;
  toastBg: string;
  terminalFg: string;
  terminalInput: string;
  extName: string;
  selection: string;
  /** list.inactiveSelectionBackground: the current row of a tree. */
  currentRow: string;
  errorAlt: string;
  /** 1 dp outline on inputs where the field colour does not stand out from its card (light). */
  fieldBorderWidth: number;
};

export const DARK_TOKENS: ChromeTokens = {
  bg: '#1e1e1e',
  accent: '#007acc',
  sidebar: '#252526',
  activity: '#333333',
  status: '#007acc',
  statusFg: '#ffffff',
  titleBar: '#1e1e1e',
  border: '#111111',
  fg: '#ffffff',
  icon: '#cccccc',
  iconMuted: '#888888',
  placeholder: '#777777',
  error: '#ff6666',
  tabBar: '#252526',
  tabInactive: '#2d2d2d',
  tabActive: '#1e1e1e',
  tabBorder: '#2d2d2d',
  tabFg: '#cccccc',
  menuBg: '#3c3c3c',
  menuFg: '#eeeeee',
  menuTile: '#505050',
  fgMuted: '#999999',
  fgSoft: '#eeeeee',
  fgDim: '#cccccc',
  handle: '#777777',
  grip: '#5a5a5a',
  guide: '#585858',
  card: '#2d2d2d',
  inputBg: '#1e1e1e',
  fieldBg: '#3c3c3c',
  buttonBg: '#007acc',
  buttonFg: '#ffffff',
  primaryBg: '#0e639c',
  bannerBg: '#5a3e00',
  errorBg: '#5a1d1d',
  errorChip: '#c72e2e',
  warnChip: '#8a6500',
  warn: '#cca700',
  added: '#73c991',
  link: '#3794ff',
  separator: '#333333',
  outline: '#454545',
  hover: '#3a3d41',
  scrim: '#00000088',
  ripple: '#FFFFFF1F',
  chipBorder: '#ffffff33',
  toastBg: '#252526',
  terminalFg: '#cccccc',
  terminalInput: '#111111',
  extName: '#4fc1ff',
  selection: '#094771',
  currentRow: '#37373d',
  errorAlt: '#f48771',
  fieldBorderWidth: 0,
};

/** Values from VS Code's Default Light Modern (extensions/theme-defaults/themes/light_modern.json). */
export const LIGHT_TOKENS: ChromeTokens = {
  bg: '#FFFFFF',
  accent: '#005FB8',
  sidebar: '#F8F8F8',
  activity: '#F8F8F8',
  status: '#F8F8F8',
  statusFg: '#3B3B3B',
  titleBar: '#F8F8F8',
  border: '#E5E5E5',
  fg: '#3B3B3B',
  icon: '#3B3B3B',
  iconMuted: '#616161',
  placeholder: '#767676',
  error: '#C72E0F',
  tabBar: '#F8F8F8',
  tabInactive: '#F8F8F8',
  tabActive: '#FFFFFF',
  tabBorder: '#E5E5E5',
  tabFg: '#3B3B3B',
  menuBg: '#F8F8F8',
  menuFg: '#3B3B3B',
  menuTile: '#E5E5E5',
  fgMuted: '#616161',
  fgSoft: '#3B3B3B',
  fgDim: '#3B3B3B',
  handle: '#616161',
  grip: '#616161',
  guide: '#A9A9A9',
  card: '#F8F8F8',
  inputBg: '#FFFFFF',
  fieldBg: '#FFFFFF',
  buttonBg: '#005FB8',
  buttonFg: '#FFFFFF',
  primaryBg: '#005FB8',
  bannerBg: '#BB800966',
  errorBg: '#F8514933',
  errorChip: '#C72E0F',
  warnChip: '#8a6500',
  warn: '#895503',
  added: '#1A7F37',
  link: '#005FB8',
  separator: '#E5E5E5',
  outline: '#CECECE',
  hover: '#E8E8E8',
  scrim: '#00000088',
  ripple: '#0000001A',
  chipBorder: '#ffffff33',
  toastBg: '#FFFFFF',
  terminalFg: '#3B3B3B',
  terminalInput: '#FFFFFF',
  extName: '#005FB8',
  selection: '#ADD6FF',
  currentRow: '#E4E6F1',
  errorAlt: '#C72E0F',
  fieldBorderWidth: 1,
};

const BY_ID: {[id: string]: ChromeTokens} = {
  'Default Dark Modern': DARK_TOKENS,
  'Default Dark+': DARK_TOKENS,
  'Default Light Modern': LIGHT_TOKENS,
  'Default Light+': LIGHT_TOKENS,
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
  return (id && BY_ID[id]) || DARK_TOKENS;
}

export function isLightTheme(id?: string): boolean {
  return chromeTokens(id) === LIGHT_TOKENS;
}

function luminance(hex: string): number | undefined {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex);
  if (!match) {
    return undefined;
  }
  const full = match[1].length === 3 ? match[1].replace(/./g, c => c + c) : match[1];
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two hex colours (alpha ignored); 0 when either is not a hex colour. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  if (la === undefined || lb === undefined) {
    return 0;
  }
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
