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

/** User setting holding the ids of hidden status bar items. */
export const HIDDEN_SETTING = 'workbench.statusBar.hidden';

/** Built-in status bar items. Extension items use their own entry id. */
export const BUILTIN_STATUS_ITEMS = [
  {id: 'brcode.position', label: 'Line and Column'},
  {id: 'brcode.saved', label: 'Saved State'},
  {id: 'brcode.wrap', label: 'Word Wrap'},
  {id: 'brcode.fontSize', label: 'Font Size'},
  {id: 'brcode.language', label: 'Language'},
  {id: 'brcode.branch', label: 'Git Branch'},
] as const;

export const parseHidden = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

export const withHidden = (hidden: string[], id: string, hide: boolean): string[] =>
  hide ? (hidden.includes(id) ? hidden : [...hidden, id]) : hidden.filter(h => h !== id);
