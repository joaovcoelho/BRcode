/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {ISearchService, type SearchHitDTO, type SearchQueryDTO} from '../core/search';

export type {SearchHitDTO, SearchQueryDTO};

export function searchFiles(query: SearchQueryDTO): Promise<SearchHitDTO[]> {
  return getServices().get(ISearchService).searchFiles(query);
}
