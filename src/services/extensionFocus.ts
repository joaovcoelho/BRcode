/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';

/** A request chip tap asks the Extensions page to open this extension. */
export const useExtensionFocus = create<{extensionId?: string; focus: (id?: string) => void}>(set => ({
  focus: extensionId => set({extensionId}),
}));
