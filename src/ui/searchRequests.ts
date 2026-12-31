/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/** What a command asks of the Search page. */
export type SearchRequest = {query?: string; showReplace?: boolean};

let listener: ((request: SearchRequest) => void) | undefined;

export const requestSearch = (request: SearchRequest): void => listener?.(request);

export function onSearchRequest(fn: (request: SearchRequest) => void): () => void {
  listener = fn;
  return () => {
    listener = listener === fn ? undefined : listener;
  };
}
