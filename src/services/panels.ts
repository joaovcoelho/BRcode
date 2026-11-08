/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';

export type ExtensionRequest = {
  extensionId?: string;
  extensionName: string;
  kind: 'pick' | 'text' | 'password' | 'signin' | 'message';
  reason: string;
  severity?: 'warning' | 'error';
};

export type Waiting = {id: number; at: number; request: ExtensionRequest; show: (fresh: boolean) => void};

// Extension prompts never open by themselves: each waits until the user opens its request, then
// until no app panel (SafeModal) is on screen. `chipHidden`: the user dismissed the chip; the
// requests stay waiting and show on the extension's page.
export const usePanels = create<{open: number; waiting: Waiting[]; chipHidden: boolean}>(() => ({
  open: 0,
  waiting: [],
  chipHidden: false,
}));

let nextId = 1;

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
export function whenUserAsks(request: ExtensionRequest): Promise<boolean> {
  return new Promise(show =>
    usePanels.setState(s => ({
      waiting: [...s.waiting, {id: nextId++, at: Date.now(), request, show}],
      chipHidden: false,
    })),
  );
}

export function hideChip(): void {
  usePanels.setState({chipHidden: true});
}

export function showRequest(id: number, now = Date.now()): void {
  const {waiting} = usePanels.getState();
  const found = waiting.find(w => w.id === id);
  if (found) {
    usePanels.setState({waiting: waiting.filter(w => w !== found)});
    found.show(now - found.at < EXPIRES_MS);
  }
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
