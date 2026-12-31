/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// What a terminal on a machine tells the app, and what the app asks of its view.

import {create} from 'zustand';

export const SSH_MARK = 'brcode-ssh:';

type Sessions = {
  /** Native session id to the secret its script prints: a server's output cannot forge it. */
  nonces: Record<string, string>;
  lost: Record<string, true>;
  /** The session whose view must take the keyboard. */
  keyboardFor: string | null;
  /** Sessions whose keyboard the lost connection closed: Reconnect opens it again. */
  reopen: Record<string, true>;
};

export const useSshSessions = create<Sessions>(() => ({nonces: {}, lost: {}, keyboardFor: null, reopen: {}}));

export function sshMark(url: string): void {
  const [, state, nonce] = url.split(':');
  useSshSessions.setState(s => {
    const lost = {...s.lost};
    if (state === 'lost') {
      lost[nonce] = true;
    } else {
      delete lost[nonce];
    }
    return {lost};
  });
}
