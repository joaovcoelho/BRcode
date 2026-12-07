/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {getConfiguration, onConfigurationChange, updateConfiguration} from '../../host/configuration';
import {HIDDEN_SETTING, parseHidden, withHidden} from '../../services/statusEntries';

/** `userOnly`: the value a write replaces; the merged value would copy workspace entries into the user setting. */
function readHidden(userOnly = false): string[] {
  try {
    return parseHidden(getConfiguration(HIDDEN_SETTING, userOnly ? 'user' : undefined));
  } catch {
    return [];
  }
}

/** Ids of the hidden status bar items, kept in the user setting `workbench.statusBar.hidden`. */
export function useHiddenStatusItems() {
  const [hidden, setHidden] = useState(readHidden);
  useEffect(() => onConfigurationChange(() => setHidden(readHidden())), []);
  const setItemHidden = (id: string, hide: boolean) => {
    const next = withHidden(readHidden(true), id, hide);
    setHidden(withHidden(readHidden(), id, hide));
    void updateConfiguration(HIDDEN_SETTING, next, 'user').catch(() => setHidden(readHidden()));
  };
  return {hidden, setItemHidden};
}
