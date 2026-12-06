/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useStatusEntries, type StatusEntry} from '../services/statusEntries';

/** Applies a sidecar `statusEntry` or `statusEntryDispose` event (src/sidecar/statusBar.ts). */
export function handleStatusEvent(event: {type: string; [key: string]: unknown}): void {
  if (event.type === 'statusEntry') {
    const entry = event.entry as StatusEntry;
    useStatusEntries.setState(s => ({entries: {...s.entries, [entry.id]: entry}}));
  } else if (event.type === 'statusEntryDispose') {
    useStatusEntries.setState(s => {
      const entries = {...s.entries};
      delete entries[String(event.id)];
      return {entries};
    });
  }
}

export function resetStatusEntries(): void {
  useStatusEntries.setState({entries: {}});
}
