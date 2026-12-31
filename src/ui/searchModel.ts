/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileMatches, TextMatch} from '../core/searchTypes';

export type SearchRow =
  | {kind: 'file'; key: string; file: FileMatches; open: boolean}
  | {kind: 'match'; key: string; file: FileMatches; match: TextMatch};

/** vendor/vscode search.collapseResults: `auto` folds files with more than 10 results. */
export type CollapseSetting = 'auto' | 'alwaysCollapse' | 'alwaysExpand';

const names = new Intl.Collator(undefined, {numeric: true});

/** VS Code's comparePaths, its default result order: a folder's files before its subfolders, each by name. */
export function comparePaths(one: string, other: string): number {
  const a = one.split('/');
  const b = other.split('/');
  for (let i = 0; ; i++) {
    const endA = i === a.length - 1;
    const endB = i === b.length - 1;
    if (endA !== endB) {
      return endA ? -1 : 1;
    }
    const order = names.compare(a[i], b[i]) || (a[i] < b[i] ? -1 : a[i] > b[i] ? 1 : 0);
    if (order || endA) {
      return order;
    }
  }
}

export const fileOpen = (file: FileMatches, folded: Record<string, boolean>, collapse: CollapseSetting): boolean =>
  !(folded[file.path] ?? (collapse === 'alwaysCollapse' || (collapse === 'auto' && file.matches.length > 10)));

export function searchRows(files: FileMatches[], folded: Record<string, boolean>, collapse: CollapseSetting): SearchRow[] {
  const rows: SearchRow[] = [];
  for (const file of files) {
    const open = fileOpen(file, folded, collapse);
    rows.push({kind: 'file', key: file.path, file, open});
    if (open) {
      for (const match of file.matches) {
        rows.push({kind: 'match', key: `${file.path}:${match.line}:${match.column}`, file, match});
      }
    }
  }
  return rows;
}

export function countLine(results: number, files: number): string {
  return `${results} ${results === 1 ? 'result' : 'results'} in ${files} ${files === 1 ? 'file' : 'files'}`;
}

/** VS Code's smart case (queryBuilder.isCaseSensitive): a capital letter, escapes aside in a regex, matches case. */
export function smartCaseSensitive(pattern: string, isRegExp: boolean): boolean {
  const text = isRegExp ? pattern.replace(/\\./g, '') : pattern;
  return text.toLowerCase() !== text;
}

/** VS Code's check of the search field (searchWidget.validateSearchInput). */
export function patternError(pattern: string, isRegExp: boolean): string {
  if (!isRegExp) {
    return '';
  }
  try {
    new RegExp(pattern);
    return '';
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
