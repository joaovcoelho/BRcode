/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {searchInText, takeHits} from '../ui/searchHits';
import {FileError, IFileService} from './files';
import {createDecorator, getServices} from './instantiation';
import {getPublishedIdentity} from './workspace';

export type SearchQueryDTO = {
  pattern: string;
  isRegex: boolean;
  isCaseSensitive: boolean;
  include?: string;
  exclude?: string;
  maxResults?: number;
};

export type SearchHitDTO = {
  uri: string;
  name: string;
  line: number;
  preview: string;
};

const DEFAULT_MAX_RESULTS = 200;
const HARD_MAX_RESULTS = 10000;

export interface ISearchService {
  searchFiles(query: SearchQueryDTO): Promise<SearchHitDTO[]>;
}

export const ISearchService = createDecorator<ISearchService>('searchService');

// ponytail: in-process C-FILE scan; vendor searchService when Metro can load vs/*
export class SearchService implements ISearchService {
  async searchFiles(query: SearchQueryDTO): Promise<SearchHitDTO[]> {
    if (!query.pattern.trim()) {
      return [];
    }
    const identity = getPublishedIdentity();
    if (!identity?.posixRoot) {
      throw new FileError('PERM', 'no workspace');
    }
    const cap = Math.min(query.maxResults ?? DEFAULT_MAX_RESULTS, HARD_MAX_RESULTS);
    return scan(getServices().get(IFileService), identity.posixRoot, query, cap);
  }
}

function basenameGlob(name: string, pattern: string): boolean {
  if (pattern === '*') {
    return true;
  }
  const re = new RegExp(
    `^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`,
  );
  return re.test(name);
}

export function registerSearch(): void {
  getServices().register(ISearchService, new SearchService());
}

async function scan(
  files: IFileService,
  dir: string,
  query: SearchQueryDTO,
  cap: number,
  acc: SearchHitDTO[] = [],
): Promise<SearchHitDTO[]> {
  if (acc.length >= cap) {
    return acc;
  }
  const searchOpts = {isRegex: query.isRegex, isCaseSensitive: query.isCaseSensitive};
  for (const entry of await files.list(dir)) {
    if (acc.length >= cap) {
      break;
    }
    if (entry.type === 'directory') {
      if (query.exclude && basenameGlob(entry.name, query.exclude)) {
        continue;
      }
      acc = await scan(files, entry.uri, query, cap, acc);
      continue;
    }
    if (entry.type !== 'file') {
      continue;
    }
    if (query.include && !basenameGlob(entry.name, query.include)) {
      continue;
    }
    if (query.exclude && basenameGlob(entry.name, query.exclude)) {
      continue;
    }
    try {
      const {text} = await files.read(entry.uri);
      acc = takeHits(acc, searchInText(text, query.pattern, entry, searchOpts), cap);
    } catch (err) {
      if (err instanceof FileError && (err.code === 'OVERSIZE' || err.code === 'NOT_UTF8')) {
        continue;
      }
      throw err;
    }
  }
  return acc;
}
