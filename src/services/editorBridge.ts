/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {Group, RangeDTO, TextEditDTO} from '../ui/monaco/protocol';

/** What src/host/editors.ts needs from the mounted editor screen (EditorShell registers it). */
export type EditorBridge = {
  /** The group whose live editor shows the uri; null when no group does (welcome page, webview, diff, closed). */
  shownGroupOf(uri: string): Group | null;
  /** `group`: the editor to edit; default the focused one. */
  applyEdits(edits: TextEditDTO[], group?: Group): void;
  select(range: RangeDTO, reveal: boolean, group?: Group): void;
  /** Runs the save path of the tab shown in `group` (default the focused one); true when the file was written. */
  saveActive(group?: Group): Promise<boolean>;
  /**
   * A replace wrote the tab's file, or its Undo did. With `edits`, a shown editor applies them as one step
   * it can undo and stays clean; without, a shown tab is loaded again.
   */
  replaced(tab: {uri: string; name: string}, edits: TextEditDTO[] | undefined): void;
  /** Opens the file as a page, as "Open Preview" does. */
  preview(uri: string): Promise<void>;
};

let current: EditorBridge | null = null;

export function setEditorBridge(bridge: EditorBridge | null): void {
  current = bridge;
}

export function getEditorBridge(): EditorBridge {
  if (!current) {
    throw new Error('editor is not ready');
  }
  return current;
}
