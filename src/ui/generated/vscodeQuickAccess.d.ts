/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The part of VS Code's matching code (vscodeQuickAccess.js) that the app calls.

export type IMatch = {start: number; end: number};
export type IFilter = (word: string, wordToMatchAgainst: string) => IMatch[] | null;
export type IPreparedQuery = {
  original: string;
  normalized: string;
  normalizedLowercase: string;
  containsPathSeparator: boolean;
  values?: IPreparedQuery[];
};
export type FuzzyScorerCache = {[key: string]: unknown};
export type IItemAccessor<T> = {
  getItemLabel(item: T): string | undefined;
  getItemDescription(item: T): string | undefined;
  getItemPath(item: T): string | undefined;
};
export function prepareQuery(original: string): IPreparedQuery;
export function scoreItemFuzzy<T>(
  item: T,
  query: IPreparedQuery,
  allowNonContiguousMatches: boolean,
  accessor: IItemAccessor<T>,
  cache: FuzzyScorerCache,
): {score: number; labelMatch?: IMatch[]; descriptionMatch?: IMatch[]};
export function compareItemsByFuzzyScore<T>(
  itemA: T,
  itemB: T,
  query: IPreparedQuery,
  allowNonContiguousMatches: boolean,
  accessor: IItemAccessor<T>,
  cache: FuzzyScorerCache,
): number;
export const matchesBaseContiguousSubString: IFilter;
export const matchesWords: IFilter;
export function or(...filters: IFilter[]): IFilter;
export function fuzzyContains(target: string, queryLower: string): boolean;
export function extractRangeFromFilter(
  filter: string,
  unless?: string[],
): {filter: string; range: {startLineNumber: number; startColumn: number}} | undefined;
