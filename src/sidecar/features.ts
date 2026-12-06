/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// U7: documents, language features, diagnostics and output between Hermes (NDJSON) and the
// vendor extension host (RPCProtocol).
//
// Hermes -> sidecar:
//   {type:'document', uri, text, versionId}   the versioned bufferText stream (KTD9)
//   rpc provideCompletionItems|provideHover|provideDefinition {uri, line, column, text?, versionId?}
//     line/column are 1-based; text/versionId flush the buffer before the request.
// Sidecar -> Hermes:
//   {type:'diagnostics', uri, items: MarkerDTO[]}   from MainThreadDiagnostics.$changeMany
//   {type:'output', name, text}                     tailed from the channel's log file (KTD20)

import * as fs from 'fs';
import * as path from 'path';
import {StringDecoder} from 'string_decoder';
import {CancellationToken} from '../../vendor/vscode/src/vs/base/common/cancellation.js';
import type {IPosition} from '../../vendor/vscode/src/vs/editor/common/core/position.js';
import {URI, type UriComponents} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {score} from '../../vendor/vscode/src/vs/editor/common/languageSelector.js';
import {ExtHostContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import type {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';

type Json = Record<string, unknown>;
type Kind = 'completion' | 'hover' | 'definition' | 'references';
type Provider = {kind: Kind; selector: any};
type Doc = {text: string; versionId: number; languageId: string};

// Under the Hermes RPC timeout (2 s), so a hanging provider cannot sink the others' answers.
const PROVIDER_TIMEOUT_MS = 1500;
// ponytail: extension -> language from a fixed table plus contributes.languages[].extensions;
// filenames, firstLine and aliases are not matched.
const languageByExt = new Map<string, string>([
  ['.txt', 'plaintext'],
  ['.js', 'javascript'],
  ['.ts', 'typescript'],
  ['.json', 'json'],
  ['.md', 'markdown'],
  ['.py', 'python'],
]);
const providers = new Map<number, Provider>();
const symbolProviders = new Set<number>();
const docs = new Map<string, Doc>();
const outputs = new Map<string, {name: string; file: string; offset: number; decoder: StringDecoder}>();

export function learnLanguages(runnable: Json[]): void {
  for (const ext of runnable) {
    const list = (ext.contributes as {languages?: unknown} | undefined)?.languages;
    for (const lang of Array.isArray(list) ? list : []) {
      for (const e of Array.isArray(lang?.extensions) ? lang.extensions : []) {
        if (typeof lang.id === 'string' && typeof e === 'string') {
          languageByExt.set(e.toLowerCase(), lang.id);
        }
      }
    }
  }
}

const SEVERITY: Record<number, string> = {1: 'hint', 2: 'info', 4: 'warning', 8: 'error'};

export function featureHandlers(emit: (msg: Json) => void): Record<string, (...args: any[]) => unknown> {
  const register = (kind: Kind) => (handle: number, selector: unknown) => {
    providers.set(handle, {kind, selector});
  };
  const tail = (id: string) => {
    const ch = outputs.get(id);
    if (!ch) {
      return;
    }
    // Only the new bytes [offset, size); the decoder carries a UTF-8 sequence split across reads.
    let text = '';
    try {
      const size = fs.statSync(ch.file).size;
      if (size < ch.offset) {
        // ponytail: a rewrite that is already longer than offset is not seen as a truncation.
        ch.offset = 0; // truncated (Clear): start over
        ch.decoder = new StringDecoder('utf8');
      }
      if (size === ch.offset) {
        return;
      }
      const buf = Buffer.alloc(size - ch.offset);
      const fd = fs.openSync(ch.file, 'r');
      try {
        const n = fs.readSync(fd, buf, 0, buf.length, ch.offset);
        ch.offset += n;
        text = ch.decoder.write(buf.subarray(0, n));
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return; // not written yet
    }
    if (text) {
      emit({type: 'output', name: ch.name, text});
    }
  };
  return {
    'MainThreadLanguageFeatures.$registerCompletionsProvider': register('completion'),
    'MainThreadLanguageFeatures.$registerHoverProvider': register('hover'),
    'MainThreadLanguageFeatures.$registerDefinitionSupport': register('definition'),
    'MainThreadLanguageFeatures.$registerReferenceSupport': register('references'),
    'MainThreadLanguageFeatures.$registerNavigateTypeSupport': (handle: number) => {
      symbolProviders.add(handle);
    },
    'MainThreadLanguageFeatures.$unregister': (handle: number) => {
      providers.delete(handle);
      symbolProviders.delete(handle);
    },
    // ponytail: owners are not tracked; the last owner to report a uri wins its markers.
    'MainThreadDiagnostics.$changeMany': (_owner: string, entries: [UriComponents, any[] | undefined][]) => {
      for (const [uri, markers] of entries) {
        emit({
          type: 'diagnostics',
          uri: URI.revive(uri).toString(),
          items: (markers ?? []).map(m => ({
            severity: SEVERITY[m.severity] ?? 'info',
            line: m.startLineNumber,
            column: m.startColumn,
            endLine: m.endLineNumber,
            endColumn: m.endColumn,
            message: m.message,
            ...(m.source ? {source: m.source} : {}),
          })),
        });
      }
    },
    // The host writes channel text to a log file and only calls $update for a visible channel,
    // so every channel is tailed (KTD20).
    // ponytail: 300 ms polling, and Clear/Replace are not mirrored (Hermes keeps shown text).
    'MainThreadOutputService.$register': (label: string, file: UriComponents) => {
      const id = `brcode.output.${outputs.size + 1}`;
      outputs.set(id, {name: label, file: URI.revive(file).fsPath, offset: 0, decoder: new StringDecoder('utf8')});
      if (outputs.size === 1) {
        setInterval(() => outputs.forEach((_ch, key) => tail(key)), 300).unref();
      }
      return id;
    },
    'MainThreadOutputService.$update': (id: string) => tail(id),
  };
}

function languageOf(uri: URI): string {
  return languageByExt.get(path.extname(uri.path).toLowerCase()) ?? 'plaintext';
}

/** Languages of the mirrored documents: their onLanguage events already fired. */
export function openLanguages(): string[] {
  return [...new Set([...docs.values()].map(d => d.languageId))];
}

export function syncDocument(rpc: RPCProtocol, raw: string, text: string, versionId?: number, language?: string): void {
  const uri = URI.parse(raw);
  const key = uri.toString();
  const old = docs.get(key);
  if (old && old.text === text) {
    return;
  }
  const next = Math.max(versionId ?? 0, (old?.versionId ?? 0) + 1);
  if (!old) {
    const languageId = language ?? languageOf(uri);
    docs.set(key, {text, versionId: next, languageId});
    rpc.getProxy(ExtHostContext.ExtHostDocumentsAndEditors).$acceptDocumentsAndEditorsDelta({
      addedDocuments: [{uri, versionId: next, lines: text.split(/\r?\n/), EOL: '\n', languageId, isDirty: false, encoding: 'utf8'}],
    });
    void rpc.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(`onLanguage:${languageId}`, 0);
    return;
  }
  const lines = old.text.split(/\r?\n/);
  rpc.getProxy(ExtHostContext.ExtHostDocuments).$acceptModelChanged(
    uri,
    {
      changes: [
        {
          range: {startLineNumber: 1, startColumn: 1, endLineNumber: lines.length, endColumn: lines[lines.length - 1].length + 1},
          rangeOffset: 0,
          rangeLength: old.text.length,
          text,
        },
      ],
      eol: '\n',
      versionId: next,
      isUndoing: false,
      isRedoing: false,
      isFlush: false,
      isEolChange: false,
      detailedReason: undefined,
    } as never,
    true,
  );
  old.text = text;
  old.versionId = next;
}

export function mirroredText(raw: string): string | undefined {
  return docs.get(URI.parse(raw).toString())?.text;
}

export function isMirrored(raw: string): boolean {
  return docs.has(URI.parse(raw).toString());
}

/** The extension host drops the document in the same delta the caller sends; this forgets the mirror. */
export function forgetDocument(raw: string): void {
  docs.delete(URI.parse(raw).toString());
}

function withTimeout<T>(p: Promise<T>): Promise<T | undefined> {
  return Promise.race([
    p.catch(() => undefined),
    new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), PROVIDER_TIMEOUT_MS).unref()),
  ]);
}

function ranked(kind: Kind, uri: URI, languageId: string): number[] {
  return [...providers]
    .filter(([, p]) => p.kind === kind)
    .map(([handle, p]) => [handle, score(p.selector, uri, languageId, true, undefined, undefined)] as const)
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([handle]) => handle);
}

export function openDocument(rpc: RPCProtocol, raw: string, text?: string, versionId?: number): {uri: URI; doc: Doc} | undefined {
  if (typeof text === 'string') {
    syncDocument(rpc, raw, text, versionId);
  }
  const uri = URI.parse(raw);
  if (!docs.has(uri.toString()) && uri.scheme === 'file') {
    try {
      // A clean buffer never streams: the POSIX mirror holds its saved text.
      syncDocument(rpc, raw, fs.readFileSync(uri.fsPath, 'utf8'));
    } catch {
      return undefined;
    }
  }
  const doc = docs.get(uri.toString());
  return doc && {uri, doc};
}

const FEATURES = new Set(['provideCompletionItems', 'provideHover', 'provideDefinition']);

export function isFeatureRequest(name: string): boolean {
  return FEATURES.has(name);
}

type Request = {uri: string; line: number; column: number; text?: string; versionId?: number};

/** Answers a language feature request; never throws, a failing provider contributes nothing. */
export async function provide(rpc: RPCProtocol, name: string, args: Request): Promise<unknown> {
  if (typeof args?.uri !== 'string') {
    return null;
  }
  const open = openDocument(rpc, args.uri, args.text, args.versionId);
  if (!open) {
    return null;
  }
  const {uri, doc} = open;
  const lf = rpc.getProxy(ExtHostContext.ExtHostLanguageFeatures);
  const pos = {lineNumber: args.line, column: args.column};
  const none = CancellationToken.None;
  if (name === 'provideCompletionItems') {
    const results = await Promise.all(
      ranked('completion', uri, doc.languageId).map(h =>
        withTimeout(lf.$provideCompletionItems(h, uri, pos, {triggerKind: 0}, none)),
      ),
    );
    return results.flatMap(r =>
      (r?.b ?? []).map((item: any) => {
        const label = typeof item.a === 'string' ? item.a : item.a.label;
        // item.i is CompletionItemInsertTextRule; 4 is InsertAsSnippet.
        const snippet = typeof item.i === 'number' && Math.floor(item.i / 4) % 2 === 1;
        return {label, insertText: typeof item.h === 'string' ? item.h : label, ...(item.c ? {detail: item.c} : {}), ...(snippet ? {snippet} : {})};
      }),
    );
  }
  if (name === 'provideHover') {
    for (const h of ranked('hover', uri, doc.languageId)) {
      const hover = await withTimeout(lf.$provideHover(h, uri, pos, undefined, none));
      if (hover?.contents?.length) {
        return hover.contents.map(c => c.value).join('\n\n');
      }
    }
    return '';
  }
  for (const h of ranked('definition', uri, doc.languageId)) {
    const links = await withTimeout(lf.$provideDefinition(h, uri, pos, none));
    if (links?.length) {
      return {uri: URI.revive(links[0].uri).toString(), line: links[0].range.startLineNumber};
    }
  }
  return null;
}

type Handler = (...args: any[]) => Promise<unknown>;

/**
 * Answers the main-side `_execute*Provider` commands that `vscode.execute*Provider` calls, with
 * the vendor result shapes (extHostApiCommands.ts). Never throws; no provider means no result.
 * Not mapped (they keep rejecting): completion, document symbols, formatting and the rest.
 */
export function languageCommands(getRpc: () => RPCProtocol | undefined): Record<string, Handler> {
  const none = CancellationToken.None;
  const atPosition = (kind: Kind, ask: (lf: ReturnType<typeof proxy>, handle: number, uri: URI, pos: IPosition) => Promise<any>): Handler =>
    async (uri: URI, pos: IPosition) => {
      const rpc = getRpc();
      const open = rpc && openDocument(rpc, uri.toString());
      if (!open) {
        return [];
      }
      const lf = proxy(rpc);
      const results = await Promise.all(ranked(kind, open.uri, open.doc.languageId).map(h => withTimeout(ask(lf, h, open.uri, pos))));
      return results.flatMap(r => r ?? []);
    };
  const revived = (items: any[]) => items.map(item => ({...item, uri: URI.revive(item.uri)}));
  return {
    _executeReferenceProvider: atPosition('references', async (lf, h, uri, pos) =>
      revived((await lf.$provideReferences(h, uri, pos, {includeDeclaration: true}, none)) ?? [])),
    _executeDefinitionProvider: atPosition('definition', async (lf, h, uri, pos) =>
      revived((await lf.$provideDefinition(h, uri, pos, none)) ?? [])),
    _executeHoverProvider: atPosition('hover', async (lf, h, uri, pos) => {
      const hover = await lf.$provideHover(h, uri, pos, undefined, none);
      return hover ? [hover] : [];
    }),
    _executeWorkspaceSymbolProvider: async (query: string) => {
      const rpc = getRpc();
      if (!rpc || !query) {
        return [];
      }
      const lf = proxy(rpc);
      const results = await Promise.all([...symbolProviders].map(async h => {
        const found = await withTimeout(lf.$provideWorkspaceSymbols(h, query, none));
        if (found?.cacheId !== undefined) {
          lf.$releaseWorkspaceSymbols(h, found.cacheId);
        }
        return (found?.symbols ?? []).map(({cacheId: _cacheId, ...symbol}) => ({
          ...symbol,
          location: {...symbol.location, uri: URI.revive(symbol.location.uri)},
        }));
      }));
      return results.flat();
    },
  };
}

const proxy = (rpc: RPCProtocol) => rpc.getProxy(ExtHostContext.ExtHostLanguageFeatures);
