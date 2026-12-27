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
import {ExtHostContext, type ICodeActionDto, type ICodeLensDto, type IDocumentFilterDto, type ISignatureHelpProviderMetadataDto, type IdentifiableInlineCompletion} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import {decodeSemanticTokensDto} from '../../vendor/vscode/src/vs/editor/common/services/semanticTokensDto.js';
import type {SemanticTokensLegend} from '../../vendor/vscode/src/vs/editor/common/languages.js';
import type {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';
import type {MainThreadHandlers} from './protocol';

type Json = Record<string, unknown>;
type PageKind = 'formatDocument' | 'formatRange' | 'formatOnType' | 'rename' | 'signatureHelp' | 'codeAction' | 'references' | 'documentHighlight' | 'documentSymbol' | 'foldingRange' | 'documentLink' | 'inlayHint' | 'codeLens' | 'selectionRange' | 'inlineCompletion' | 'semanticTokens';
type Kind = 'completion' | 'hover' | 'definition' | PageKind;
type Provider = {kind: Kind; selector: IDocumentFilterDto[]; triggers?: string[]; retriggers?: string[]; kinds?: string[]; resolves?: boolean; legend?: SemanticTokensLegend};
const PAGE_KINDS = new Set<Kind>(['formatDocument', 'formatRange', 'formatOnType', 'rename', 'signatureHelp', 'codeAction', 'references', 'documentHighlight', 'documentSymbol', 'foldingRange', 'documentLink', 'inlayHint', 'codeLens', 'selectionRange', 'inlineCompletion', 'semanticTokens']);
type Doc = {text: string; versionId: number; languageId: string};

// Under the Hermes RPC timeout (2 s), so a hanging provider cannot sink the others' answers.
// shortcut: a list that arrives after the timeout (code lenses, inlay hints, links) is never released in the
// extension host; release late results if a slow provider shows memory growth.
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
// The last signature help per provider: the next request passes it back as the active one and releases it.
const signatureHelps = new Map<number, {id: number}>();
// The last code action lists by `handle:cacheId`: the page gets titles only, and applies by list and index.
const codeActionLists = new Map<string, ICodeActionDto[]>();
// The last code lens lists by `handle:cacheId`: the page gets titles only, and runs or resolves a lens by list and index.
const codeLensLists = new Map<string, ICodeLensDto[]>();
// The last inline completion lists by `handle:pid`: the page gets text and range only, and reports which item to run on accept.
const inlineCompletionLists = new Map<string, IdentifiableInlineCompletion[]>();
const listKey = (handle: number, cacheId: unknown) => `${handle}:${cacheId}`;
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

/** Monaco language ids a selector covers; a filter without a language (pattern or scheme only) covers all. */
function languagesOf(selector: any): string[] {
  const filters = Array.isArray(selector) ? selector : [selector];
  return [...new Set(filters.map(f => (typeof f === 'string' ? f : f?.language) ?? '*'))] as string[];
}

export function featureHandlers(emit: (msg: Json) => void): MainThreadHandlers {
  // The page mirrors these kinds as Monaco providers, so it gets the full list after each change.
  const announce = () =>
    emit({
      type: 'providers',
      items: [...providers]
        .filter(([, p]) => PAGE_KINDS.has(p.kind))
        .map(([handle, p]) => ({
          handle,
          kind: p.kind,
          languages: languagesOf(p.selector),
          ...(p.triggers ? {triggers: p.triggers} : {}),
          ...(p.retriggers ? {retriggers: p.retriggers} : {}),
          ...(p.kinds ? {kinds: p.kinds} : {}),
          ...(p.legend ? {legend: p.legend} : {}),
        })),
    });
  const register = <Rest extends unknown[]>(kind: Kind, extra: (...rest: Rest) => Partial<Provider> = () => ({})) =>
    (handle: number, selector: IDocumentFilterDto[], ...rest: Rest) => {
      providers.set(handle, {kind, selector, ...extra(...rest)});
      if (PAGE_KINDS.has(kind)) {
        announce();
      }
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
    'MainThreadLanguageFeatures.$registerDocumentHighlightProvider': register('documentHighlight'),
    'MainThreadLanguageFeatures.$registerDocumentSymbolProvider': register('documentSymbol'),
    'MainThreadLanguageFeatures.$registerFoldingRangeProvider': register('foldingRange'),
    'MainThreadLanguageFeatures.$registerDocumentLinkProvider': register('documentLink'),
    'MainThreadLanguageFeatures.$registerInlayHintsProvider': register('inlayHint'),
    // shortcut: provider change events ($emitCodeLensEvent, $emitInlayHintsEvent, $emitFoldingRangeEvent) are not
    // forwarded, so a provider's refresh shows on the next edit; send the page a refresh when a provider needs it.
    'MainThreadLanguageFeatures.$registerCodeLensSupport': register('codeLens'),
    'MainThreadLanguageFeatures.$registerSelectionRangeProvider': register('selectionRange'),
    'MainThreadLanguageFeatures.$registerInlineCompletionsSupport': register('inlineCompletion'),
    // shortcut: range semantic token providers are not mirrored, add $registerDocumentRangeSemanticTokensProvider when a provider has no full-document one.
    'MainThreadLanguageFeatures.$registerDocumentSemanticTokensProvider': register('semanticTokens', (legend: SemanticTokensLegend) => ({legend})),
    'MainThreadLanguageFeatures.$registerNavigateTypeSupport': (handle: number) => {
      symbolProviders.add(handle);
    },
    'MainThreadLanguageFeatures.$registerDocumentFormattingSupport': register('formatDocument'),
    'MainThreadLanguageFeatures.$registerRangeFormattingSupport': register('formatRange'),
    'MainThreadLanguageFeatures.$registerOnTypeFormattingSupport': register('formatOnType', (triggers: string[]) => ({triggers})),
    'MainThreadLanguageFeatures.$registerRenameSupport': register('rename', (resolves: boolean) => ({resolves})),
    'MainThreadLanguageFeatures.$registerSignatureHelpProvider': register(
      'signatureHelp',
      (metadata: ISignatureHelpProviderMetadataDto) => ({
        triggers: [...metadata.triggerCharacters],
        retriggers: [...metadata.retriggerCharacters],
      }),
    ),
    'MainThreadLanguageFeatures.$registerCodeActionSupport': register(
      'codeAction',
      (metadata: {providedKinds?: readonly string[]}, _displayName: string, _extensionId: string, resolves: boolean) => ({
        resolves,
        ...(metadata.providedKinds ? {kinds: [...metadata.providedKinds]} : {}),
      }),
    ),
    'MainThreadLanguageFeatures.$unregister': (handle: number) => {
      const page = PAGE_KINDS.has(providers.get(handle)?.kind as Kind);
      providers.delete(handle);
      symbolProviders.delete(handle);
      signatureHelps.delete(handle);
      codeActionLists.forEach((_list, key) => key.startsWith(`${handle}:`) && codeActionLists.delete(key));
      codeLensLists.forEach((_list, key) => key.startsWith(`${handle}:`) && codeLensLists.delete(key));
      inlineCompletionLists.forEach((_list, key) => key.startsWith(`${handle}:`) && inlineCompletionLists.delete(key));
      if (page) {
        announce();
      }
    },
    // ponytail: owners are not tracked; the last owner to report a uri wins its markers.
    'MainThreadDiagnostics.$changeMany': (_owner, entries) => {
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

function withTimeout<T>(p: Promise<T>, ms = PROVIDER_TIMEOUT_MS): Promise<T | undefined> {
  return Promise.race([
    p.catch(() => undefined),
    new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), ms).unref()),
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

const FEATURES = new Set([
  'provideCompletionItems',
  'provideHover',
  'provideDefinition',
  'provideDocumentFormattingEdits',
  'provideDocumentRangeFormattingEdits',
  'provideOnTypeFormattingEdits',
  'provideRenameEdits',
  'resolveRenameLocation',
  'provideSignatureHelp',
  'provideCodeActions',
  'applyCodeAction',
  'releaseCodeActions',
  'provideReferences',
  'provideDocumentHighlights',
  'provideDocumentSymbols',
  'provideFoldingRanges',
  'provideDocumentLinks',
  'provideInlayHints',
  'provideCodeLenses',
  'resolveCodeLens',
  'runCodeLens',
  'releaseCodeLenses',
  'provideSelectionRanges',
  'provideInlineCompletions',
  'runInlineCompletion',
  'releaseInlineCompletions',
  'provideDocumentSemanticTokens',
  'provideWorkspaceSymbols',
]);

export function isFeatureRequest(name: string): boolean {
  return FEATURES.has(name);
}

type Request = {
  /** Workspace symbols: the search text; no document is involved. */
  query?: string;
  uri: string;
  line: number;
  column: number;
  text?: string;
  versionId?: number;
  /** The provider the page registered a Monaco provider for. */
  handle?: number;
  options?: {tabSize: number; insertSpaces: boolean};
  range?: unknown;
  ch?: string;
  newName?: string;
  context?: {triggerKind: number; triggerCharacter?: string; isRetrigger: boolean};
  codeContext?: {only?: string; trigger: number};
  includeDeclaration?: boolean;
  /** Selection ranges: the positions to expand from. */
  positions?: unknown[];
  /** Code actions and code lenses: the list the page was given, and the item's place in it. */
  cacheId?: number;
  index?: number;
  /** Inline completions: the list the page was given. */
  pid?: number;
  /** Inline completions: Monaco's trigger kind and the suggest widget item the ghost text builds on. */
  inline?: {triggerKind: number; selectedSuggestionInfo?: {range: unknown; text: string}};
  /** Releasing inline completions: why Monaco dropped the list. */
  reason?: {kind: 'lostRace' | 'tokenCancellation' | 'other' | 'empty' | 'notTaken'};
};

const DEFAULT_OPTIONS = {tabSize: 4, insertSpaces: true};
// A rename provider may run a language server; the edits then land in the open buffers.
const RENAME_PROVIDER_TIMEOUT_MS = 8000;

/** Applies a WorkspaceEdit DTO through the bulk edit service; false when it was not applied. */
export type ApplyWorkspaceEdit = (edit: unknown) => Promise<boolean>;
/** Runs an extension command by id through the extension host. */
export type RunCommand = (id: string, args: unknown[]) => Promise<unknown>;

async function providePageFeature(
  lf: ReturnType<typeof proxy>,
  name: string,
  args: Request,
  uri: URI,
  applyEdit?: ApplyWorkspaceEdit,
  runCommand?: RunCommand,
): Promise<unknown> {
  const none = CancellationToken.None;
  const handle = args.handle as number;
  const pos = {lineNumber: args.line, column: args.column};
  const options = args.options ?? DEFAULT_OPTIONS;
  if (name === 'provideDocumentFormattingEdits') {
    return (await withTimeout(lf.$provideDocumentFormattingEdits(handle, uri, options, none))) ?? null;
  }
  if (name === 'provideDocumentRangeFormattingEdits') {
    return (await withTimeout(lf.$provideDocumentRangeFormattingEdits(handle, uri, args.range as never, options, none))) ?? null;
  }
  if (name === 'provideOnTypeFormattingEdits') {
    return (await withTimeout(lf.$provideOnTypeFormattingEdits(handle, uri, pos, String(args.ch), options, none))) ?? null;
  }
  if (name === 'resolveRenameLocation') {
    return providers.get(handle)?.resolves ? (await withTimeout(lf.$resolveRenameLocation(handle, uri, pos, none))) ?? null : null;
  }
  if (name === 'provideRenameEdits') {
    const edit = await withTimeout(lf.$provideRenameEdits(handle, uri, pos, String(args.newName), none), RENAME_PROVIDER_TIMEOUT_MS);
    if (!edit) {
      return null;
    }
    if (edit.rejectReason) {
      return {edits: [], rejectReason: edit.rejectReason};
    }
    // The page cannot edit other files, so every edit goes through the bulk edit service (the
    // open tab keeps one undo step via the app) and Monaco gets nothing left to apply.
    const applied = applyEdit ? await applyEdit(edit).catch(() => false) : false;
    return applied ? {edits: []} : {edits: [], rejectReason: 'The rename could not be applied.'};
  }
  if (name === 'provideCodeActions') {
    const list = await withTimeout(lf.$provideCodeActions(handle, uri, args.range as never, args.codeContext as never, none));
    if (!list) {
      return null;
    }
    codeActionLists.set(listKey(handle, list.cacheId), [...list.actions]);
    // The page never sees an edit or command: it only reports which action to run.
    return {cacheId: list.cacheId, actions: list.actions.map(({edit: _edit, command: _command, ...shown}) => shown)};
  }
  if (name === 'releaseCodeActions') {
    codeActionLists.delete(listKey(handle, args.cacheId));
    lf.$releaseCodeActions(handle, args.cacheId as number);
    return null;
  }
  if (name === 'provideReferences') {
    const found = await withTimeout(lf.$provideReferences(handle, uri, pos, {includeDeclaration: args.includeDeclaration !== false}, none));
    // shortcut: references in other files are dropped, upgrade when models for unopened files exist
    return (found ?? []).filter(l => URI.revive(l.uri).toString() === uri.toString()).map(l => ({range: l.range}));
  }
  if (name === 'provideDocumentHighlights') {
    return ((await withTimeout(lf.$provideDocumentHighlights(handle, uri, pos, none))) ?? []).map(h => ({range: h.range, kind: h.kind}));
  }
  if (name === 'provideDocumentSymbols') {
    return (await withTimeout(lf.$provideDocumentSymbols(handle, uri, none))) ?? [];
  }
  if (name === 'provideFoldingRanges') {
    // The extension host already made the lines 1-based, as Monaco wants them.
    const ranges = await withTimeout(lf.$provideFoldingRanges(handle, uri, {}, none));
    // null, not [], so Monaco keeps its indentation folding when the provider has no answer.
    return ranges ? ranges.map(r => ({start: r.start, end: r.end, ...(r.kind ? {kind: r.kind.value} : {})})) : null;
  }
  if (name === 'provideDocumentLinks') {
    const list = await withTimeout(lf.$provideDocumentLinks(handle, uri, none));
    if (list?.cacheId !== undefined) {
      lf.$releaseDocumentLinks(handle, list.cacheId);
    }
    // shortcut: links are not resolved, so one without a url is dropped, add resolve when a provider needs it.
    // shortcut: only web links are kept, the page's editor cannot open file: or command: links, route them to the app when needed.
    return (list?.links ?? []).flatMap(l => {
      const url = l.url && (typeof l.url === 'string' ? l.url : URI.revive(l.url).toString());
      return url && /^(https?|mailto):/i.test(url) ? [{range: l.range, url}] : [];
    });
  }
  if (name === 'provideInlayHints') {
    const list = await withTimeout(lf.$provideInlayHints(handle, uri, args.range as never, none));
    if (list?.cacheId !== undefined) {
      lf.$releaseInlayHints(handle, list.cacheId);
    }
    // shortcut: label parts become one string and their commands, locations and text edits are dropped, add resolve when a provider needs it.
    return (list?.hints ?? []).map(h => ({
      label: typeof h.label === 'string' ? h.label : h.label.map(part => part.label).join(''),
      position: h.position,
      ...(h.kind ? {kind: h.kind} : {}),
      ...(h.paddingLeft ? {paddingLeft: true} : {}),
      ...(h.paddingRight ? {paddingRight: true} : {}),
      ...(h.tooltip ? {tooltip: h.tooltip} : {}),
    }));
  }
  if (name === 'provideCodeLenses') {
    const list = await withTimeout(lf.$provideCodeLenses(handle, uri, none));
    if (!list) {
      return null;
    }
    codeLensLists.set(listKey(handle, list.cacheId), [...list.lenses]);
    // The page never sees a command: it shows the title and reports which lens to run.
    return {cacheId: list.cacheId, lenses: list.lenses.map((l, index) => ({range: l.range, index, ...(l.command ? {title: l.command.title} : {})}))};
  }
  if (name === 'resolveCodeLens' || name === 'runCodeLens') {
    const lenses = codeLensLists.get(listKey(handle, args.cacheId));
    const lens = lenses?.[args.index as number];
    if (!lens) {
      return null;
    }
    if (!lens.command && name === 'resolveCodeLens') {
      lens.command = (await withTimeout(lf.$resolveCodeLens(handle, lens, none)))?.command;
    }
    if (name === 'resolveCodeLens') {
      return lens.command ? {title: lens.command.title} : null;
    }
    // shortcut: only extension commands run, an editor or workbench command id fails, wire the app command bus if a provider returns one.
    return lens.command && runCommand ? runCommand(lens.command.id, lens.command.arguments ?? []).then(() => true, () => false) : false;
  }
  if (name === 'releaseCodeLenses') {
    codeLensLists.delete(listKey(handle, args.cacheId));
    lf.$releaseCodeLenses(handle, args.cacheId as number);
    return null;
  }
  if (name === 'provideInlineCompletions') {
    const now = Date.now();
    // shortcut: the 1.5 s provider limit applies, a slower AI provider shows nothing, raise it with the app-side RPC timeout.
    const list = await withTimeout(
      lf.$provideInlineCompletions(
        handle,
        uri,
        pos,
        {
          triggerKind: args.inline?.triggerKind ?? 0,
          selectedSuggestionInfo: args.inline?.selectedSuggestionInfo as never,
          requestUuid: `${handle}-${now}`,
          includeInlineEdits: false,
          includeInlineCompletions: true,
          requestIssuedDateTime: now,
          earliestShownDateTime: now,
        },
        none,
      ),
    );
    if (!list) {
      return null;
    }
    inlineCompletionLists.set(listKey(handle, list.pid), [...list.items]);
    // The page never sees a command: it only reports which item was accepted.
    return {
      pid: list.pid,
      items: list.items.flatMap((item, index) =>
        item.insertText === undefined ? [] : [{insertText: item.insertText, index, ...(item.range ? {range: item.range} : {}), ...(item.command ? {hasCommand: true} : {})}],
      ),
    };
  }
  if (name === 'runInlineCompletion') {
    const command = inlineCompletionLists.get(listKey(handle, args.pid))?.[args.index as number]?.command;
    // shortcut: only extension commands run, an editor or workbench command id fails, wire the app command bus if a provider returns one.
    return command && runCommand ? runCommand(command.id, command.arguments ?? []).then(() => true, () => false) : false;
  }
  if (name === 'releaseInlineCompletions') {
    inlineCompletionLists.delete(listKey(handle, args.pid));
    lf.$freeInlineCompletionsList(handle, args.pid as number, args.reason ?? {kind: 'other'});
    return null;
  }
  if (name === 'provideDocumentSemanticTokens') {
    // Always a full request (previous result 0): the host then sends no delta and its result id can be released at once.
    const encoded = await withTimeout(lf.$provideDocumentSemanticTokens(handle, uri, 0, none));
    if (!encoded) {
      return null;
    }
    const tokens = decodeSemanticTokensDto(encoded);
    lf.$releaseDocumentSemanticTokens(handle, tokens.id);
    return tokens.type === 'full' ? {data: Array.from(tokens.data)} : null;
  }
  if (name === 'provideSelectionRanges') {
    return (await withTimeout(lf.$provideSelectionRanges(handle, uri, (args.positions ?? []) as never, none))) ?? [];
  }
  if (name === 'applyCodeAction') {
    const action = codeActionLists.get(listKey(handle, args.cacheId))?.[args.index as number];
    if (!action) {
      return false;
    }
    let {edit, command} = action;
    if (providers.get(handle)?.resolves && action.cacheId && !edit) {
      const resolved = await withTimeout(lf.$resolveCodeAction(handle, action.cacheId, none), RENAME_PROVIDER_TIMEOUT_MS);
      edit = resolved?.edit ?? edit;
      command = resolved?.command ?? command;
    }
    if (edit && !(applyEdit && (await applyEdit(edit).catch(() => false)))) {
      return false;
    }
    // shortcut: only extension commands run, an editor or workbench command id fails, wire the app command bus if a provider returns one.
    return command && runCommand ? runCommand(command.id, command.arguments ?? []).then(() => true, () => false) : true;
  }
  const previous = signatureHelps.get(handle) as ({id: number} & Json) | undefined;
  const context = {
    triggerKind: args.context?.triggerKind ?? 1,
    triggerCharacter: args.context?.triggerCharacter,
    isRetrigger: args.context?.isRetrigger === true,
    activeSignatureHelp: args.context?.isRetrigger ? (previous as never) : undefined,
  };
  const help = await withTimeout(lf.$provideSignatureHelp(handle, uri, pos, context, none));
  if (previous) {
    lf.$releaseSignatureHelp(handle, previous.id);
  }
  if (!help) {
    signatureHelps.delete(handle);
    return null;
  }
  signatureHelps.set(handle, help);
  const rest: Partial<typeof help> = {...help};
  delete rest.id;
  return rest;
}

const PAGE_FEATURES = new Map<string, PageKind>([
  ['provideDocumentFormattingEdits', 'formatDocument'],
  ['provideDocumentRangeFormattingEdits', 'formatRange'],
  ['provideOnTypeFormattingEdits', 'formatOnType'],
  ['provideRenameEdits', 'rename'],
  ['resolveRenameLocation', 'rename'],
  ['provideSignatureHelp', 'signatureHelp'],
  ['provideCodeActions', 'codeAction'],
  ['applyCodeAction', 'codeAction'],
  ['releaseCodeActions', 'codeAction'],
  ['provideReferences', 'references'],
  ['provideDocumentHighlights', 'documentHighlight'],
  ['provideDocumentSymbols', 'documentSymbol'],
  ['provideFoldingRanges', 'foldingRange'],
  ['provideDocumentLinks', 'documentLink'],
  ['provideInlayHints', 'inlayHint'],
  ['provideCodeLenses', 'codeLens'],
  ['resolveCodeLens', 'codeLens'],
  ['runCodeLens', 'codeLens'],
  ['releaseCodeLenses', 'codeLens'],
  ['provideSelectionRanges', 'selectionRange'],
  ['provideInlineCompletions', 'inlineCompletion'],
  ['runInlineCompletion', 'inlineCompletion'],
  ['releaseInlineCompletions', 'inlineCompletion'],
  ['provideDocumentSemanticTokens', 'semanticTokens'],
]);

/** Requests that act on a list the sidecar already holds, not on the document. */
const LIST_CALLS = new Set(['releaseCodeActions', 'resolveCodeLens', 'runCodeLens', 'releaseCodeLenses', 'runInlineCompletion', 'releaseInlineCompletions']);

/** Answers a language feature request; never throws, a failing provider contributes nothing. */
export async function provide(
  rpc: RPCProtocol,
  name: string,
  args: Request,
  applyEdit?: ApplyWorkspaceEdit,
  runCommand?: RunCommand,
): Promise<unknown> {
  if (LIST_CALLS.has(name)) {
    // The buffer these carry can already be the next file's (Monaco drops a list while it loads another), so it is not synced.
    const lf = rpc.getProxy(ExtHostContext.ExtHostLanguageFeatures);
    return args?.handle !== undefined && providers.get(args.handle)?.kind === PAGE_FEATURES.get(name)
      ? providePageFeature(lf, name, args, URI.parse(String(args.uri ?? 'inmemory:')), applyEdit, runCommand)
      : null;
  }
  if (name === 'provideWorkspaceSymbols') {
    return pageWorkspaceSymbols(rpc, String(args?.query ?? ''));
  }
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
  const pageKind = PAGE_FEATURES.get(name);
  if (pageKind) {
    return args.handle !== undefined && providers.get(args.handle)?.kind === pageKind
      ? providePageFeature(lf, name, args, uri, applyEdit, runCommand)
      : null;
  }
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
      return rpc && query ? workspaceSymbols(rpc, query) : [];
    },
  };
}

async function workspaceSymbols(rpc: RPCProtocol, query: string) {
  const lf = proxy(rpc);
  const none = CancellationToken.None;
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
}

// shortcut: a symbol whose provider gave no range (needs $resolveWorkspaceSymbol) opens at line 1, resolve it when such a provider appears.
async function pageWorkspaceSymbols(rpc: RPCProtocol, query: string) {
  return (await workspaceSymbols(rpc, query)).map(s => ({
    name: s.name,
    containerName: s.containerName ?? '',
    uri: s.location.uri.toString(),
    line: s.location.range?.startLineNumber ?? 1,
  }));
}

const proxy = (rpc: RPCProtocol) => rpc.getProxy(ExtHostContext.ExtHostLanguageFeatures);
