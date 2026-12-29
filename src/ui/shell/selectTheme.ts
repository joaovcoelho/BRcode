/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getConfiguration, updateConfiguration} from '../../host/configuration';
import {useExtensionPrompts} from '../../host/quickInput';
import {OFFERED_THEMES} from '../../host/settingsModel';
import {themeOf} from '../../host/themes';

// Below zero: the extension host's card ids never are.
let lastId = 0;

/** VS Code's workbench.action.selectTheme on the app's quick pick. */
export function selectTheme(): void {
  if (useExtensionPrompts.getState().prompt) {
    return;
  }
  const current = themeOf(getConfiguration('workbench.colorTheme') as string | undefined).id;
  const close = () => useExtensionPrompts.setState({prompt: undefined});
  useExtensionPrompts.setState({
    prompt: {
      kind: 'pick',
      id: --lastId,
      extensionName: 'BRcode',
      reason: 'Select Color Theme',
      back: false,
      busy: false,
      enabled: true,
      canPickMany: false,
      items: OFFERED_THEMES.map((id, handle) => ({handle, label: themeOf(id).label, description: id === current ? 'current' : undefined})),
      selected: [],
      send: event => {
        if (event.event === 'selection') {
          void updateConfiguration('workbench.colorTheme', OFFERED_THEMES[event.handles[0]], 'user').catch(() => {});
        } else if (event.event === 'accept') {
          close();
        }
      },
    },
  });
}
