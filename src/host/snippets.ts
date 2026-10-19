/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {CompletionDTO} from '../ui/monaco/protocol';

export function parseSnippetFile(text: string): CompletionDTO[] {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isObj(parsed)) {
      return [];
    }
    const items: CompletionDTO[] = [];
    for (const snippet of Object.values(parsed)) {
      if (!isObj(snippet)) {
        continue;
      }
      const body = bodyText(snippet.body);
      if (body === undefined) {
        continue;
      }
      for (const prefix of prefixList(snippet.prefix)) {
        items.push({label: prefix, insertText: body, kind: 'snippet', snippet: true});
      }
    }
    return items;
  } catch {
    return [];
  }
}

function prefixList(raw: unknown): string[] {
  if (typeof raw === 'string' && raw) {
    return [raw];
  }
  if (Array.isArray(raw)) {
    return raw.filter((p): p is string => typeof p === 'string' && p !== '');
  }
  return [];
}

function bodyText(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw)) {
    return raw.filter((line): line is string => typeof line === 'string').join('\n');
  }
  return undefined;
}

function isObj(v: unknown): v is {[key: string]: unknown} {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
