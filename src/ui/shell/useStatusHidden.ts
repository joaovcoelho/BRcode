/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {getConfiguration, onConfigurationChange, updateConfiguration} from '../../host/configuration';
import {HIDDEN_SETTING, parseHidden, withHidden} from '../../services/statusEntries';

function readHidden(): string[] {
  try {
    return parseHidden(getConfiguration(HIDDEN_SETTING));
  } catch {
    return [];
  }
}

/** Ids of the hidden status bar items, kept in the user setting `workbench.statusBar.hidden`. */
export function useHiddenStatusItems() {
  const [hidden, setHidden] = useState(readHidden);
  useEffect(() => onConfigurationChange(() => setHidden(readHidden())), []);
  const setItemHidden = (id: string, hide: boolean) => {
    const next = withHidden(readHidden(), id, hide);
    setHidden(next);
    void updateConfiguration(HIDDEN_SETTING, next, 'user').catch(() => setHidden(readHidden()));
  };
  return {hidden, setItemHidden};
}
