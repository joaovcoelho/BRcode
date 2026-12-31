/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/** A text search as both engines take it: the sidecar's ripgrep and the in-app scan. */
export type TextSearchRequest = {
  pattern: string;
  isRegExp: boolean;
  isCaseSensitive: boolean;
  isWordMatch: boolean;
  /** Absent: no limit. */
  maxResults?: number;
  excludes: string[];
  /** "files to include" as globs; empty: every file. */
  includes: string[];
  /** Only these files (open editors, changed files), already filtered by the globs. */
  only?: string[];
  useIgnoreFiles: boolean;
  useGlobalIgnoreFiles: boolean;
  useParentIgnoreFiles: boolean;
  followSymlinks: boolean;
  /** Tabs with unsaved edits, by workspace-relative path: searched instead of the file on disk. */
  dirty: Array<{path: string; text: string}>;
};

/** Lines and columns are 1-based, as in the editor. `before`, `inside` and `after` are the row's text. */
export type TextMatch = {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  before: string;
  inside: string;
  after: string;
  /** VS Code's preview line and where the match is in it: what a replacement is computed from. */
  context: string;
  contextStart: number;
  contextEnd: number;
};

/**
 * `stamp` marks the text that was searched, `disk` the file under a tab with unsaved edits: a replace
 * refuses a file whose stamps no longer hold.
 */
export type FileMatches = {path: string; matches: TextMatch[]; stamp?: string; disk?: string};

/** Length and FNV-1a of a text, the same in the sidecar and the app. */
export function textStamp(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return `${text.length}:${hash >>> 0}`;
}

export type TextSearchDone = {limitHit: boolean; error?: string};
