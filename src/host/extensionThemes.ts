/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The extension themes the sidecar resolved (src/sidecar/themes.ts). App storage keeps their names and the
// chosen one, so the app has it from the first frame, before the extension host runs.

import {storageGet, storageSet, type Json} from './configuration';
import {extensionTheme, extensionThemeList, setExtensionThemes, type Theme} from './themes';

const KEY = 'themes.extension';

type Stored = {list: Array<{id: string; label: string}>; chosen?: Theme};

const listeners = new Set<() => void>();
let loaded = false;
let chosen: Theme | undefined;

export function onExtensionThemes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const isTheme = (value: unknown): value is Theme => {
  const theme = value as Theme | null | undefined;
  return typeof theme?.id === 'string' && typeof theme.label === 'string' && typeof theme.type === 'string' && typeof theme.colors?.['editor.background'] === 'string';
};

function store(): void {
  const value: Stored = {list: extensionThemeList(), chosen};
  storageSet(KEY, value as unknown as Json, 'app').catch(() => {});
}

export function loadExtensionThemes(): void {
  if (loaded) {
    return;
  }
  let value: Partial<Stored> | null;
  try {
    value = storageGet(KEY, 'app') as unknown as Partial<Stored> | null;
  } catch {
    return; // the configuration service is not up yet
  }
  loaded = true;
  chosen = isTheme(value?.chosen) ? value.chosen : undefined;
  setExtensionThemes(Array.isArray(value?.list) ? value.list : [], chosen ? [chosen] : []);
}

/** The theme in force: its colours are kept when it is an extension's. */
export function keepColorTheme(id: string): void {
  const theme = extensionTheme(id);
  if (theme && theme !== chosen) {
    chosen = theme;
    store();
  }
}

/** Every theme of the installed and enabled extensions, as the sidecar sends them. */
export function receiveExtensionThemes(args: unknown): void {
  const themes = Array.isArray(args) ? args.filter(isTheme) : [];
  loaded = true;
  setExtensionThemes(themes.map(({id, label}) => ({id, label})), themes);
  chosen = chosen && extensionTheme(chosen.id);
  store();
  listeners.forEach(listener => listener());
}
