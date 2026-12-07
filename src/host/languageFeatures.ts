/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import type {CompletionDTO, DecorationDTO, FeatureArgs, FeatureName, ProviderDTO} from '../ui/monaco/protocol';
import {isUserSettingsUri} from './configuration';
import {invokeMainThread} from './extHost';

export type DefinitionHit = {line: number; uri?: string};

/** 1-based editor position; `text`/`versionId` flush the buffer before the request (KTD9). */
export type FeaturePosition = {line: number; column: number; uri?: string; text?: string; versionId?: number};

const isHidden = (uri?: string): boolean => !!uri && isUserSettingsUri(uri);

// The extension host only sees the POSIX mirror: SAF uris map to their file:// twin.
function forHost<T extends {uri?: string}>(position?: T): T | undefined {
  if (!position?.uri) {
    return position;
  }
  const {toFileUri} = require('./workspace') as typeof import('./workspace');
  return {...position, uri: toFileUri(position.uri)};
}

export function registerLanguageFeatures(): void {
  // providers live on the Node sidecar (src/sidecar/features.ts)
}

let providers: ProviderDTO[] = [];
const providerListeners = new Set<(items: ProviderDTO[]) => void>();

export function setProviders(items: ProviderDTO[]): void {
  providers = items;
  providerListeners.forEach(listener => listener(items));
}

export const getProviders = (): ProviderDTO[] => providers;

/** Told the full provider list on every change; returns the unsubscribe. */
export function onProvidersChanged(listener: (items: ProviderDTO[]) => void): () => void {
  providerListeners.add(listener);
  return () => void providerListeners.delete(listener);
}

let decorations: DecorationDTO[] = [];
const decorationListeners = new Set<(items: DecorationDTO[]) => void>();

export function setDecorations(items: DecorationDTO[]): void {
  decorations = items;
  decorationListeners.forEach(listener => listener(items));
}

export const getDecorations = (): DecorationDTO[] => decorations;

/** Told the full decoration set on every change; returns the unsubscribe. */
export function onDecorationsChanged(listener: (items: DecorationDTO[]) => void): () => void {
  decorationListeners.add(listener);
  return () => void decorationListeners.delete(listener);
}

/** Formatting, rename and signature help requests from the page; null when nothing answers. */
export async function requestFeature(name: FeatureName, args: FeatureArgs): Promise<unknown> {
  if (isHidden(args.uri)) {
    return null;
  }
  try {
    return (await invokeMainThread(name, forHost(args))) ?? null;
  } catch {
    return null;
  }
}

export type WorkspaceSymbolHit = {name: string; containerName: string; uri: string; line: number};

export async function workspaceSymbols(query: string): Promise<WorkspaceSymbolHit[]> {
  try {
    const hits = await invokeMainThread('provideWorkspaceSymbols', {query});
    return Array.isArray(hits) ? hits : [];
  } catch {
    return [];
  }
}

export async function completeItems(position?: FeaturePosition): Promise<CompletionDTO[]> {
  if (isHidden(position?.uri)) {
    return [];
  }
  let ehItems: CompletionDTO[] = [];
  try {
    ehItems = mapCompletions(await invokeMainThread('provideCompletionItems', forHost(position)));
  } catch {
    // ponytail: EH not ready → skip contributed completions
  }
  const snippets = await loadSnippetCompletions();
  return [...ehItems, ...snippets, ...enabledExtensionSnippets(position?.uri)];
}

export async function hoverAt(position?: FeaturePosition): Promise<string> {
  if (isHidden(position?.uri)) {
    return '';
  }
  try {
    return mapHover(await invokeMainThread('provideHover', forHost(position)));
  } catch {
    return '';
  }
}

export async function definitionAt(position?: FeaturePosition): Promise<DefinitionHit | undefined> {
  if (isHidden(position?.uri)) {
    return undefined;
  }
  try {
    const asked = forHost(position);
    const hit = mapDefinition(await invokeMainThread('provideDefinition', asked));
    // A hit in the asked file keeps the editor's own uri, so it reveals instead of reopening.
    // ponytail: hits in other files stay file:// mirror uris.
    return hit?.uri && hit.uri === asked?.uri ? {...hit, uri: position?.uri} : hit;
  } catch {
    return undefined;
  }
}

function enabledExtensionSnippets(uri?: string): CompletionDTO[] {
  const {contributedLanguage, extensionSnippets} = require('./extensions') as typeof import('./extensions');
  const {languageOf} = require('../ui/languageOf') as typeof import('../ui/languageOf');
  const name = uri ? decodeURIComponent(uri).replace(/^.*[/:]/, '') : '';
  try {
    return extensionSnippets(name ? contributedLanguage(name) ?? languageOf(name) : undefined);
  } catch {
    return []; // no configuration service (unit tests)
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
    if ((row as {snippet?: unknown}).snippet === true) {
      item.snippet = true;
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

