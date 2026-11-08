/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';

type Waiting = {at: number; show: (fresh: boolean) => void};

// Extension prompts never open by themselves: each waits until the user taps "An extension needs
// input", then until no app panel (SafeModal) is on screen.
export const usePanels = create<{open: number; waiting: Waiting[]}>(() => ({open: 0, waiting: []}));

// The sidecar stops waiting for an answer after 10 minutes; an older request has no one to answer.
const EXPIRES_MS = 10 * 60_000;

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

/** Resolves true when the user asks to see this request, false when it expired first. */
export function whenUserAsks(): Promise<boolean> {
  return new Promise(show => usePanels.setState(s => ({waiting: [...s.waiting, {at: Date.now(), show}]})));
}

export function showNextRequest(now = Date.now()): void {
  const {waiting} = usePanels.getState();
  const next = waiting.findIndex(w => now - w.at < EXPIRES_MS);
  const expired = next < 0 ? waiting : waiting.slice(0, next);
  usePanels.setState({waiting: next < 0 ? [] : waiting.slice(next + 1)});
  expired.forEach(w => w.show(false));
  if (next >= 0) {
    waiting[next].show(true);
  }
}
