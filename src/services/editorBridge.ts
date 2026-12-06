/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {RangeDTO, TextEditDTO} from '../ui/monaco/protocol';

/** What src/host/editors.ts needs from the mounted editor screen (EditorShell registers it). */
export type EditorBridge = {
  /** The tab shown by Monaco; null for the welcome page, a webview or a diff. */
  activeTextUri(): string | null;
  applyEdits(edits: TextEditDTO[]): void;
  select(range: RangeDTO, reveal: boolean): void;
  /** Runs the save path of the active tab; true when the file was written. */
  saveActive(): Promise<boolean>;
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
