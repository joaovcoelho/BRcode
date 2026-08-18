/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import type {CompletionDTO} from '../ui/monaco/protocol';
import {invokeMainThread} from './extHost';

export type DefinitionHit = {line: number; uri?: string};

export function registerLanguageFeatures(): void {
  // providers live on the Node sidecar (eh-bootstrap vscode.languages)
}

export async function completeItems(position?: {
  line: number;
  column: number;
  uri?: string;
}): Promise<CompletionDTO[]> {
  let ehItems: CompletionDTO[] = [];
  try {
    ehItems = mapCompletions(await invokeMainThread('provideCompletionItems', position));
  } catch {
    // ponytail: EH not ready → skip contributed completions
  }
  const snippets = await loadSnippetCompletions();
  return [...ehItems, ...snippets];
}

export async function hoverAt(position?: {
  line: number;
  column: number;
  uri?: string;
}): Promise<string> {
  try {
    return mapHover(await invokeMainThread('provideHover', position));
  } catch {
    return '';
  }
}

export async function definitionAt(position?: {
  line: number;
  column: number;
  uri?: string;
}): Promise<DefinitionHit | undefined> {
  try {
    return mapDefinition(await invokeMainThread('provideDefinition', position));
  } catch {
    return undefined;
  }
}

export async function formatText(text?: string): Promise<string | undefined> {
  try {
    return mapFormat(await invokeMainThread('provideDocumentFormattingEdits', {text}));
  } catch {
    return undefined;
  }
}

async function loadSnippetCompletions(): Promise<CompletionDTO[]> {
  const identity = getPublishedIdentity();
  if (!identity) {
    return [];
  }
  const {list, read} = loadFiles();
  const {parseSnippetFile} = require('./snippets') as typeof import('./snippets');
  const vscodeDir = `${asFileUri(toAbs(identity.posixRoot)).replace(/\/$/, '')}/.vscode`;
  try {
    const entries = await list(vscodeDir);
    const out: CompletionDTO[] = [];
    for (const entry of entries) {
      if (entry.type !== 'file' || !entry.name.endsWith('.code-snippets')) {
        continue;
      }
      try {
        const text = (await read(entry.uri)).text;
        out.push(...parseSnippetFile(text));
      } catch {
        // ponytail: skip unreadable snippet files
      }
    }
    return out;
  } catch {
    return [];
  }
}

function loadFiles(): {
  list: (uri: string) => Promise<import('../core/files').FileEntryDTO[]>;
  read: (uri: string) => Promise<import('../core/files').ReadResultDTO>;
} {
  return require('./files');
}

function mapCompletions(raw: unknown): CompletionDTO[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const items: CompletionDTO[] = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') {
      continue;
    }
    const label = (row as {label?: unknown}).label;
    const insertText = (row as {insertText?: unknown}).insertText;
    if (typeof label !== 'string' || typeof insertText !== 'string') {
      continue;
    }
    const item: CompletionDTO = {label, insertText};
    const kind = (row as {kind?: unknown}).kind;
    if (typeof kind === 'string') {
      item.kind = kind;
    }
    const detail = (row as {detail?: unknown}).detail;
    if (typeof detail === 'string') {
      item.detail = detail;
    }
    items.push(item);
  }
  return items;
}

function mapHover(raw: unknown): string {
  if (typeof raw === 'string') {
    return raw;
  }
  if (!raw || typeof raw !== 'object') {
    return '';
  }
  const contents = (raw as {contents?: unknown}).contents;
  if (typeof contents === 'string') {
    return contents;
  }
  return '';
}

function mapDefinition(raw: unknown): DefinitionHit | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const start = (raw as {range?: {start?: {line?: unknown}}}).range?.start;
  const fromRange = start && typeof start.line === 'number' ? start.line + 1 : undefined;
  const line = fromRange ?? (raw as {line?: unknown}).line;
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) {
    return undefined;
  }
  const uriRaw = (raw as {uri?: unknown}).uri;
  const uri = typeof uriRaw === 'string' ? uriRaw : uriRaw != null ? String(uriRaw) : undefined;
  return uri ? {line, uri} : {line};
}

function mapFormat(raw: unknown): string | undefined {
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw) && raw[0] && typeof raw[0] === 'object') {
    const text = (raw[0] as {newText?: unknown}).newText;
    return typeof text === 'string' ? text : undefined;
  }
  return undefined;
}
