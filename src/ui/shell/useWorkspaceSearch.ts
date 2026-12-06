/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useState } from 'react';
import { searchFiles } from '../../host/search';
import { MAX_SEARCH_HITS, type SearchHit } from '../searchHits';
import type { SearchPaneState } from './SidebarPane';

/** Search in Files: query, options and hits; `onOpenHit` is supplied by the caller. */
export function useWorkspaceSearch(
  workspaceUri: string | null,
  setError: (message: string) => void,
): Omit<SearchPaneState, 'onOpenHit'> {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchCase, setSearchCase] = useState(false);
  const [searchHits, setSearchHits] = useState<Array<SearchHit>>([]);
  const [searchNote, setSearchNote] = useState('');

  const runSearch = async () => {
    if (!workspaceUri) {
      return;
    }
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      setSearchNote('');
      return;
    }
    try {
      const hits = await searchFiles({
        pattern: q,
        isRegex: searchRegex,
        isCaseSensitive: searchCase,
        maxResults: MAX_SEARCH_HITS,
      });
      setSearchHits(
        hits.map((hit) => ({
          uri: hit.uri,
          name: hit.name,
          line: hit.line,
          preview: hit.preview,
        })),
      );
      setSearchNote(hits.length ? `${hits.length} hits` : 'No hits');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return {
    query: searchQuery,
    onQuery: setSearchQuery,
    matchCase: searchCase,
    onToggleCase: () => setSearchCase((on) => !on),
    regex: searchRegex,
    onToggleRegex: () => setSearchRegex((on) => !on),
    note: searchNote,
    hits: searchHits,
    onRun: () => void runSearch(),
  };
}
