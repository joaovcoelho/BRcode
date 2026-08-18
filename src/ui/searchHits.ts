/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export const MAX_SEARCH_HITS = 200;

export type SearchHit = {
  uri: string;
  name: string;
  line: number;
  preview: string;
};

export type SearchTextOptions = {
  isRegex?: boolean;
  isCaseSensitive?: boolean;
};

export function searchInText(
  text: string,
  query: string,
  file: {uri: string; name: string},
  options: SearchTextOptions = {},
): Array<SearchHit> {
  const q = query.trim();
  if (!q) {
    return [];
  }
  const {isRegex = false, isCaseSensitive = false} = options;
  let matches: (line: string) => boolean;
  if (isRegex) {
    try {
      const re = new RegExp(q, isCaseSensitive ? '' : 'i');
      matches = line => re.test(line);
    } catch {
      return [];
    }
  } else if (isCaseSensitive) {
    matches = line => line.includes(q);
  } else {
    const needle = q.toLowerCase();
    matches = line => line.toLowerCase().includes(needle);
  }
  const hits: Array<SearchHit> = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!matches(lines[i])) {
      continue;
    }
    hits.push({
      uri: file.uri,
      name: file.name,
      line: i + 1,
      preview: lines[i].trim().slice(0, 120),
    });
  }
  return hits;
}

export function takeHits(
  acc: Array<SearchHit>,
  more: Array<SearchHit>,
  cap = MAX_SEARCH_HITS,
): Array<SearchHit> {
  if (acc.length >= cap) {
    return acc;
  }
  return acc.concat(more.slice(0, cap - acc.length));
}
