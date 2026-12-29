/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo, useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';
import { getConfiguration, onConfigurationChange } from '../../host/configuration';
import { keepColorTheme, loadExtensionThemes, onExtensionThemes } from '../../host/extensionThemes';
import { chromeTokens, DEFAULT_COLOR_THEME, resolveColorTheme, type ChromeTokens } from '../../host/themes';

export const MIN_ZOOM_LEVEL = -3;
export const MAX_ZOOM_LEVEL = 5;
/** The title, tab, status and activity bars keep their height: zoom stops growing their text here. */
export const BAR_MAX_ZOOM_LEVEL = 2;
const TOUCH_TARGET = 44;
const DEFAULT_TERMINAL_FONT = 13;
const MIN_TERMINAL_FONT = 6;
const MAX_TERMINAL_FONT = 100;
const DEFAULT_EDITOR_FONT = 14;
export const MIN_EDITOR_FONT = 6;
export const MAX_EDITOR_FONT = 40;

/** VS Code's rule: each zoom level is a 1.2 step. */
export function zoomFactor(level: number): number {
  const clamped = Number.isFinite(level) ? Math.min(MAX_ZOOM_LEVEL, Math.max(MIN_ZOOM_LEVEL, level)) : 0;
  return 1.2 ** clamped;
}

export type Chrome = {
  themeId: string;
  tokens: ChromeTokens;
  /** A fixed size scaled by window.zoomLevel. */
  z: (px: number) => number;
  /** Like z, for text and glyphs inside the fixed-height bars: capped at zoom level +2. */
  zb: (px: number) => number;
  /** A touch target: zoom can grow it, never below 44 dp. */
  tap: number;
  /** terminal.integrated.fontSize as the user set it; 13 (the line-mode size) when unset. */
  terminalFontSize: number;
  /** editor.fontSize, clamped; 14 when unset. */
  editorFontSize: number;
};

let snapshot: Chrome | undefined;
let snapshotKey = '';
// False while the configuration service is not up yet: the next read looks again instead of caching the defaults.
let ready = false;
const subscribers = new Set<() => void>();

function build(themeId: string, factor: number, terminalFontSize: number, editorFontSize: number): Chrome {
  const barFactor = Math.min(factor, zoomFactor(BAR_MAX_ZOOM_LEVEL));
  return {
    themeId,
    tokens: chromeTokens(themeId),
    z: (px) => Math.round(px * factor),
    zb: (px) => Math.round(px * barFactor),
    tap: Math.max(TOUCH_TARGET, Math.round(TOUCH_TARGET * factor)),
    terminalFontSize,
    editorFontSize,
  };
}

/** Reads the settings and the OS scheme once; replaces the snapshot only when something it holds changed. */
function recompute(): boolean {
  ready = true;
  const read = (key: string, scope?: 'user'): unknown => {
    try {
      return getConfiguration(key, scope);
    } catch {
      ready = false;
      return undefined;
    }
  };
  // Before the first resolve, so the first frame has the chosen extension theme.
  loadExtensionThemes();
  const configured = read('workbench.colorTheme');
  const themeId = resolveColorTheme(
    read('window.autoDetectColorScheme') === true,
    Appearance.getColorScheme(),
    typeof configured === 'string' && configured ? configured : DEFAULT_COLOR_THEME,
  );
  const level = read('window.zoomLevel');
  const factor = zoomFactor(typeof level === 'number' ? level : 0);
  const font = read('terminal.integrated.fontSize', 'user');
  const terminalFontSize =
    typeof font === 'number' && Number.isFinite(font)
      ? Math.min(MAX_TERMINAL_FONT, Math.max(MIN_TERMINAL_FONT, Math.round(font)))
      : DEFAULT_TERMINAL_FONT;
  const editorFont = read('editor.fontSize');
  const editorFontSize =
    typeof editorFont === 'number' && Number.isFinite(editorFont)
      ? Math.min(MAX_EDITOR_FONT, Math.max(MIN_EDITOR_FONT, Math.round(editorFont)))
      : DEFAULT_EDITOR_FONT;
  keepColorTheme(themeId);
  const key = `${themeId}|${factor}|${terminalFontSize}|${editorFontSize}`;
  // The same id has new tokens when its extension's theme arrives or changes.
  if (snapshot && key === snapshotKey && snapshot.tokens === chromeTokens(themeId)) {
    return false;
  }
  snapshotKey = key;
  snapshot = build(themeId, factor, terminalFontSize, editorFontSize);
  return true;
}

/** Recomputes now and tells the subscribers if the theme, zoom or a font size changed. */
export function refreshChrome(): void {
  if (recompute()) {
    subscribers.forEach((notify) => notify());
  }
}

let listening = false;

function current(): Chrome {
  if (!listening) {
    // Attached on first use, before the first read, so no change slips between the two.
    listening = true;
    onConfigurationChange(refreshChrome);
    onExtensionThemes(refreshChrome);
    Appearance.addChangeListener(refreshChrome);
  }
  if (!snapshot || !ready) {
    recompute();
  }
  return snapshot!;
}

function subscribe(notify: () => void): () => void {
  subscribers.add(notify);
  return () => subscribers.delete(notify);
}

/** Tokens of the current theme for leaf components. */
export function useThemeTokens(): ChromeTokens {
  return useSyncExternalStore(subscribe, () => current().tokens);
}

/** The resolved theme tokens and the zoom helpers; re-renders the caller when they change. */
export function useChrome(): Chrome {
  return useSyncExternalStore(subscribe, current);
}

/** Styles built from the tokens and the zoom: `make` is a module-level function, so the result is cached per theme and zoom. */
export function useStyles<T>(make: (chrome: Chrome) => T): T {
  const chrome = useSyncExternalStore(subscribe, current);
  return useMemo(() => make(chrome), [chrome, make]);
}
