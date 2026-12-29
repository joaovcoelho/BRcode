/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getConfiguration, updateConfiguration} from '../../host/configuration';
import {useExtensionPrompts} from '../../host/quickInput';
import {offeredThemes} from '../../host/settingsModel';
import {extensionThemeList, themeOf} from '../../host/themes';

// Below zero: the extension host's card ids never are.
let lastId = 0;

/** VS Code's workbench.action.selectTheme on the app's quick pick. */
export function selectTheme(): void {
  if (useExtensionPrompts.getState().prompt) {
    return;
  }
  const current = themeOf(getConfiguration('workbench.colorTheme') as string | undefined).id;
  const ids = offeredThemes();
  // By the list's label: an extension theme that is not resolved yet still has its name.
  const labelOf = (id: string) => extensionThemeList().find(theme => theme.id === id)?.label ?? themeOf(id).label;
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
      items: ids.map((id, handle) => ({handle, label: labelOf(id), description: id === current ? 'current' : undefined})),
      selected: [],
      send: event => {
        if (event.event === 'selection') {
          void updateConfiguration('workbench.colorTheme', ids[event.handles[0]], 'user').catch(() => {});
        } else if (event.event === 'accept') {
          close();
        }
      },
    },
  });
}
