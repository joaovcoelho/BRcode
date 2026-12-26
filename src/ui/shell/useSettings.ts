/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useState, type ComponentProps, type RefObject } from 'react';
import { updateConfiguration } from '../../host/configuration';
import { checkForUpdates } from '../../host/updates';
import type { MonacoHandle } from '../MonacoEditor';
import type { SettingsView } from '../SettingsView';
import { MAX_EDITOR_FONT, MIN_EDITOR_FONT, useChrome } from './useChrome';

/** Editor font size and the effective color theme, plus the Settings page and Licenses dialog state. */
export function useSettings(monaco: RefObject<MonacoHandle | null>, onEditSettingsJson: (key?: string) => void) {
  const { themeId, editorFontSize: fontSize } = useChrome();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');

  const bumpFont = (delta: number) => {
    const next = Math.min(MAX_EDITOR_FONT, Math.max(MIN_EDITOR_FONT, fontSize + delta));
    monaco.current?.font(next);
    void updateConfiguration('editor.fontSize', next, 'user').catch(() => {});
  };

  /** `query` filters the page, like VS Code's openSettings argument. */
  const openSettings = (query = '') => {
    setSettingsQuery(query);
    setSettingsOpen(true);
  };

  const settingsProps: ComponentProps<typeof SettingsView> = {
    visible: settingsOpen,
    initialQuery: settingsQuery,
    onClose: () => setSettingsOpen(false),
    onOpenLicenses: () => setLicensesOpen(true),
    onCheckUpdates: () => void checkForUpdates({ manual: true }),
    onEditSettingsJson: key => {
      setSettingsOpen(false);
      onEditSettingsJson(key);
    },
  };

  return {
    fontSize,
    themeId,
    settingsOpen,
    licensesOpen,
    bumpFont,
    openSettings,
    openLicenses: () => setLicensesOpen(true),
    settingsProps,
    licensesProps: { visible: licensesOpen, onClose: () => setLicensesOpen(false) },
  };
}
