/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';

/** One extension status bar item as the sidecar sends it (src/sidecar/statusBar.ts). */
export type StatusEntry = {
  id: string;
  extensionId?: string;
  name: string;
  text: string;
  tooltip?: string;
  command?: {id: string; arguments?: unknown[]};
  color?: string | {id?: string};
  backgroundColor?: string;
  ariaLabel?: string;
  alignLeft: boolean;
  priority?: number;
};

export const useStatusEntries = create<{entries: Record<string, StatusEntry>}>(() => ({entries: {}}));
