/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';

/** A request chip tap asks the Extensions page to open this extension. `extensionsOpen`: its drawer is on screen. `drawerOpen`: any drawer is. */
export const useExtensionFocus = create<{extensionId?: string; extensionsOpen: boolean; drawerOpen: boolean; focus: (id?: string) => void}>(set => ({
  extensionsOpen: false,
  drawerOpen: false,
  focus: extensionId => set({extensionId}),
}));
