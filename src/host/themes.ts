/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import generated from './generated/themes.json';
import used from './themeColors.json';

/** With `min`, the first colour that reaches that contrast on `over`, else the last one. */
type ColorUse = string | string[] | {color: string[]; over: string; min?: number};

/** The VS Code colour behind each name is in themeColors.json. */
export type ChromeTokens = Record<keyof typeof used.tokens, string> & {
  /** Behind a dialog. VS Code draws no scrim. */
  scrim: string;
  /** Android's press ripple. */
  ripple: string;
  switchThumbOn: string;
};

export type Theme = {id: string; label: string; type: string; colors: {[id: string]: string}};

const THEMES: {[id: string]: Omit<Theme, 'id'>} = generated.themes;
const RENAMED: {[id: string]: string} = generated.renamed;

export const COLOR_THEME_IDS = Object.keys(THEMES);
export const DEFAULT_COLOR_THEME = generated.defaults.dark;
export const LIGHT_COLOR_THEME = generated.defaults.light;

/** The theme a settings value names, old names included (VS Code's migrateThemeSettingsId); the default for one BRcode does not have. */
export function themeOf(id: string = DEFAULT_COLOR_THEME): Theme {
  const now = RENAMED[id] ?? id;
  const known = Object.hasOwn(THEMES, now) ? now : DEFAULT_COLOR_THEME;
  return {id: known, ...THEMES[known]};
}

export function isLightTheme(id?: string): boolean {
  return /light/i.test(themeOf(id).type);
}

/** Monaco's own theme of each kind: it gives the syntax colours under VS Code's colours. */
const MONACO_BASE: {[type: string]: string} = {light: 'vs', dark: 'vs-dark', hcDark: 'hc-black', hcLight: 'hc-light'};

export type EditorTheme = {base: string; colors: Theme['colors']};

export function editorTheme(id: string): EditorTheme {
  const {type, colors} = themeOf(id);
  return {base: MONACO_BASE[type], colors};
}

/** window.autoDetectColorScheme on: the OS scheme picks the theme; off: workbench.colorTheme applies. */
export function resolveColorTheme(
  autoDetect: boolean,
  scheme: 'light' | 'dark' | null | undefined,
  configured: string,
): string {
  if (!autoDetect) {
    return themeOf(configured).id;
  }
  return scheme === 'light' ? LIGHT_COLOR_THEME : DEFAULT_COLOR_THEME;
}

const channels = (hex: string) => [1, 3, 5, 7].map(i => parseInt(hex.slice(i, i + 2) || 'ff', 16));

/** `color` drawn over the opaque `under`: for places that show other content through a see-through colour. */
export function flatten(color: string, under: string): string {
  const [top, below] = [channels(color), channels(under)];
  const alpha = top[3] / 255;
  return `#${[0, 1, 2].map(i => Math.round(top[i] * alpha + below[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
}

/** `colors` drawn over `under`: the first that reaches `min` against it, else the last. */
function firstReadable(colors: string[], under: string, min: number): string {
  const drawn = colors.map(color => flatten(color, under));
  return drawn.find(color => contrastRatio(color, under) >= min) ?? drawn[drawn.length - 1];
}

function pick({colors}: Theme, use: ColorUse): string {
  const {color, over, min = 0} = typeof use === 'object' && 'over' in use ? use : {color: use, over: undefined};
  const found = [color].flat().map(id => colors[id]).filter(Boolean);
  return over ? firstReadable(found, colors[over], min) : found[0];
}

/** The colours of VS Code's charts, then of its terminal: foreground, background, cursor and the 16 ANSI colours, without transparency. */
export const chartColors = (id: string): string[] => used.charts.map(use => pick(themeOf(id), use));
export function terminalPalette(id: string): string[] {
  const [fg, bg, ...rest] = used.terminal.map(use => pick(themeOf(id), use));
  return [fg, bg, ...rest].map(color => flatten(color, bg));
}

const cache: {[id: string]: ChromeTokens} = {};

export function chromeTokens(id?: string): ChromeTokens {
  const theme = themeOf(id);
  const make = (): ChromeTokens => {
    const t = Object.fromEntries(Object.entries(used.tokens).map(([name, use]) => [name, pick(theme, use)])) as Record<keyof typeof used.tokens, string>;
    return {
      ...t,
      switchThumbOn: firstReadable([t.buttonFg, t.bg], t.switchOn, 3),
      scrim: '#00000088',
      ripple: isLightTheme(theme.id) ? '#0000001A' : '#FFFFFF1F',
    };
  };
  return (cache[theme.id] ??= make());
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
