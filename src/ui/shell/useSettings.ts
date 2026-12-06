/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useState, type ComponentProps, type RefObject } from 'react';
import { getConfiguration, updateConfiguration } from '../../host/configuration';
import { DEFAULT_COLOR_THEME } from '../../host/themes';
import { checkForUpdates } from '../../host/updates';
import type { MonacoHandle } from '../MonacoEditor';
import type { SettingsDialog } from './Dialogs';

const MIN_FONT = 10;
const MAX_FONT = 22;

function editorFontFromConfig(): number {
  try {
    const size = getConfiguration('editor.fontSize');
    if (typeof size !== 'number' || !Number.isFinite(size)) {
      return 14;
    }
    return Math.min(MAX_FONT, Math.max(MIN_FONT, Math.round(size)));
  } catch {
    return 14;
  }
}

function themeFromConfig(): string {
  try {
    const id = getConfiguration('workbench.colorTheme');
    return typeof id === 'string' && id ? id : DEFAULT_COLOR_THEME;
  } catch {
    return DEFAULT_COLOR_THEME;
  }
}

/** Editor font size and color theme, their Settings and Licenses dialogs. */
export function useSettings(monaco: RefObject<MonacoHandle | null>) {
  const [fontSize, setFontSize] = useState(editorFontFromConfig);
  const [themeId, setThemeId] = useState(themeFromConfig);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [settingsError, setSettingsError] = useState('');

  const bumpFont = (delta: number) => {
    const next = Math.min(MAX_FONT, Math.max(MIN_FONT, fontSize + delta));
    setFontSize(next);
    monaco.current?.font(next);
    void updateConfiguration('editor.fontSize', next, 'user').catch((err: unknown) => {
      setSettingsError(err instanceof Error ? err.message : String(err));
    });
  };

  const applyTheme = async (id: string) => {
    try {
      await updateConfiguration('workbench.colorTheme', id, 'user');
      setThemeId(id);
      setSettingsError('');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : String(err));
    }
  };

  const openSettings = (clearError = false) => {
    if (clearError) {
      setSettingsError('');
    }
    setSettingsOpen(true);
  };

  const settingsProps: ComponentProps<typeof SettingsDialog> = {
    visible: settingsOpen,
    error: settingsError,
    fontSize,
    themeId,
    onClose: () => setSettingsOpen(false),
    onBumpFont: bumpFont,
    onApplyTheme: (id) => void applyTheme(id),
    onOpenLicenses: () => setLicensesOpen(true),
    onCheckUpdates: () => void checkForUpdates({manual: true}),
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
