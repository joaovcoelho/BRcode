/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { getConfiguration } from '../../host/configuration';
import { chromeTokens, DEFAULT_COLOR_THEME, resolveColorTheme, type ChromeTokens } from '../../host/themes';
import { useConfigVersion } from './useConfigVersion';

export const MIN_ZOOM_LEVEL = -3;
export const MAX_ZOOM_LEVEL = 5;
const TOUCH_TARGET = 44;

/** VS Code's rule: each zoom level is a 1.2 step. */
export function zoomFactor(level: number): number {
  const clamped = Number.isFinite(level) ? Math.min(MAX_ZOOM_LEVEL, Math.max(MIN_ZOOM_LEVEL, level)) : 0;
  return 1.2 ** clamped;
}

export function readSetting(key: string): unknown {
  try {
    return getConfiguration(key);
  } catch {
    return undefined;
  }
}

export function themeIdFor(scheme: 'light' | 'dark' | null | undefined): string {
  const configured = readSetting('workbench.colorTheme');
  return resolveColorTheme(
    readSetting('window.autoDetectColorScheme') !== false,
    scheme,
    typeof configured === 'string' && configured ? configured : DEFAULT_COLOR_THEME,
  );
}

/** Tokens of the current theme for leaf components. Does not subscribe: their parents re-render on a theme change. */
export function useThemeTokens(): ChromeTokens {
  return chromeTokens(themeIdFor(useColorScheme()));
}

export type Chrome = {
  themeId: string;
  tokens: ChromeTokens;
  /** A fixed size scaled by window.zoomLevel. */
  z: (px: number) => number;
  /** A touch target: zoom can grow it, never below 44 dp. */
  tap: number;
};

/** Styles built from the tokens and the zoom: `make` is a module-level function, so the result is cached per theme and zoom. */
export function useStyles<T>(make: (chrome: Chrome) => T): T {
  const chrome = useChrome();
  return useMemo(() => make(chrome), [chrome, make]);
}

/** The resolved theme tokens and the zoom helpers; re-renders the caller after every configuration write. */
export function useChrome(): Chrome {
  useConfigVersion();
  const themeId = themeIdFor(useColorScheme());
  const level = readSetting('window.zoomLevel');
  const factor = zoomFactor(typeof level === 'number' ? level : 0);
  return useMemo(() => {
    const z = (px: number) => Math.round(px * factor);
    return { themeId, tokens: chromeTokens(themeId), z, tap: Math.max(TOUCH_TARGET, z(TOUCH_TARGET)) };
  }, [themeId, factor]);
}
