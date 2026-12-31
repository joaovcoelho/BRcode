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
  useIgnoreFiles: boolean;
  useGlobalIgnoreFiles: boolean;
  useParentIgnoreFiles: boolean;
  followSymlinks: boolean;
  /** Tabs with unsaved edits, by workspace-relative path: searched instead of the file on disk. */
  dirty: Array<{path: string; text: string}>;
};

/** Lines and columns are 1-based, as in the editor. `before`, `inside` and `after` are the row's text. */
export type TextMatch = {line: number; column: number; endLine: number; endColumn: number; before: string; inside: string; after: string};

export type FileMatches = {path: string; matches: TextMatch[]};

export type TextSearchDone = {limitHit: boolean; error?: string};
