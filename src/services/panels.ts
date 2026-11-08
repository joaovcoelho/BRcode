/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';

/** How many app panels (SafeModal) are on screen; extension prompts wait until none is. */
export const usePanels = create<{open: number}>(() => ({open: 0}));

export function panelShown(): () => void {
  usePanels.setState(s => ({open: s.open + 1}));
  return () => usePanels.setState(s => ({open: s.open - 1}));
}

export function whenScreenFree(): Promise<void> {
  return new Promise(resolve => {
    if (usePanels.getState().open === 0) {
      resolve();
      return;
    }
    const stop = usePanels.subscribe(s => {
      if (s.open === 0) {
        stop();
        resolve();
      }
    });
  });
}
