/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useState, type ComponentProps, type RefObject } from 'react';
import { getConfiguration, updateConfiguration } from '../../host/configuration';
import { checkForUpdates } from '../../host/updates';
import type { MonacoHandle } from '../MonacoEditor';
import type { SettingsView } from '../SettingsView';
import { useChrome } from './useChrome';

const MIN_FONT = 6;
const MAX_FONT = 40;

function read(key: string): unknown {
  try {
    return getConfiguration(key);
  } catch {
    return undefined;
  }
}

function editorFontFromConfig(): number {
  const size = read('editor.fontSize');
  if (typeof size !== 'number' || !Number.isFinite(size)) {
    return 14;
  }
  return Math.min(MAX_FONT, Math.max(MIN_FONT, Math.round(size)));
}

/** Editor font size and the effective color theme, plus the Settings page and Licenses dialog state. */
export function useSettings(monaco: RefObject<MonacoHandle | null>, onEditSettingsJson: () => void) {
  const { themeId } = useChrome();
  const fontSize = editorFontFromConfig();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);

  const bumpFont = (delta: number) => {
    const next = Math.min(MAX_FONT, Math.max(MIN_FONT, fontSize + delta));
    monaco.current?.font(next);
    void updateConfiguration('editor.fontSize', next, 'user').catch(() => {});
  };

  const openSettings = () => setSettingsOpen(true);

  const settingsProps: ComponentProps<typeof SettingsView> = {
    visible: settingsOpen,
    onClose: () => setSettingsOpen(false),
    onOpenLicenses: () => setLicensesOpen(true),
    onCheckUpdates: () => void checkForUpdates({ manual: true }),
    onEditSettingsJson: () => {
      setSettingsOpen(false);
      onEditSettingsJson();
    },
  };

  return {
    fontSize,
    themeId,
    settingsOpen,
    licensesOpen,
    bumpFont,
    openSettings,
    settingsProps,
    licensesProps: { visible: licensesOpen, onClose: () => setLicensesOpen(false) },
  };
}
