/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {Group, RangeDTO, TextEditDTO} from '../ui/monaco/protocol';

/** `from`: the text the tab held when the file was checked; `to`: what it holds now. `saved`: `to` is on disk. */
export type Replaced = {uri: string; from: string; to: string; saved: boolean; edits?: TextEditDTO[]};

/** The edits as the page takes them: without `edits`, one over the whole text. */
export function pageEdits({uri, from, to, edits}: Replaced): TextEditDTO[] {
  const all = edits ?? [{range: {startLine: 1, startColumn: 1, endLine: 1, endColumn: 1}, text: to}];
  return [{...all[0], uri, from, ...(!edits && {whole: true})} as TextEditDTO, ...all.slice(1)];
}

const PAGE = 'brcode:page/';
/** The page answers in the order it is asked. */
const asked: Array<(answer: string) => void> = [];
const ANSWER_MS = 3000;

/** Sends a request to the editor page. False: it kept the user's text, or never answered. No page: true. */
export function askEditorPage(send: (() => void) | undefined): Promise<boolean> {
  if (!send) {
    return Promise.resolve(true);
  }
  return new Promise(resolve => {
    const done = (answer: string) => {
      clearTimeout(timer);
      resolve(answer !== 'kept' && answer !== '');
    };
    const timer = setTimeout(() => {
      asked.splice(asked.indexOf(done), 1);
      done('');
    }, ANSWER_MS);
    asked.push(done);
    send();
  });
}

/** True when a saved text of the page is an answer to `askEditorPage`. */
export function pageAnswered(uri: string): boolean {
  if (!uri.startsWith(PAGE)) {
    return false;
  }
  asked.shift()?.(uri.slice(PAGE.length));
  return true;
}

/** What src/host/editors.ts needs from the mounted editor screen (EditorShell registers it). */
export type EditorBridge = {
  /** The group whose live editor shows the uri; null when no group does (welcome page, webview, diff, closed). */
  shownGroupOf(uri: string): Group | null;
  /** `group`: the editor to edit; default the focused one. */
  applyEdits(edits: TextEditDTO[], group?: Group): void;
  select(range: RangeDTO, reveal: boolean, group?: Group): void;
  /** Runs the save path of the tab shown in `group` (default the focused one); true when the file was written. */
  saveActive(group?: Group): Promise<boolean>;
  /** Resolves once the app holds all that was typed in the shown editors. */
  flush(): Promise<void>;
  /**
   * A replace wrote the tab's file, or its Undo did. False: a shown editor holds other text than `from`
   * (the user typed), and keeps it.
   */
  replaced(change: Replaced): Promise<boolean>;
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
