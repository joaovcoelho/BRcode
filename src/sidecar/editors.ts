/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// One editor group, one text editor (id brcode-editor-1) shown to the vendor extension host, plus
// the document lifecycle the app reports (a1 editor model contract).
//
// Hermes -> sidecar:
//   {type:'editor', uri: string | null, selection?: Range, visibleRange?: Range}
//   {type:'documentClosed', uri}  {type:'documentDirty', uri, dirty}  {type:'documentSaved', uri}
// Sidecar -> Hermes (hostRequest): showDocument, applyEdits, setSelection, saveDocument.
// Range is 1-based {startLine, startColumn, endLine, endColumn}; uris are file:// strings.

import {URI, type UriComponents} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {ExtHostContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import type {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';
import {applyTextEdits} from './bulkEdits.js';
import {clearDecorations} from './decorations.js';
import {forgetDocument, isMirrored, mirroredText, openDocument, syncDocument} from './features.js';
import type {MainThreadHandlers} from './protocol';

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
type Handler = (...args: any[]) => unknown;
type Range = {startLine: number; startColumn: number; endLine: number; endColumn: number};
type IRange = {startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number};
type ISelection = {selectionStartLineNumber: number; selectionStartColumn: number; positionLineNumber: number; positionColumn: number};
type EditorMessage = {type: string; uri?: unknown; selection?: Range; visibleRange?: Range; dirty?: unknown};

export const EDITOR_ID = 'brcode-editor-1';
const QUICK_TIMEOUT_MS = 10_000;
const SHOW_TIMEOUT_MS = 60_000;
const EDITOR_WAIT_MS = 5_000;
const MESSAGES = new Set(['editor', 'documentClosed', 'documentDirty', 'documentSaved']);
// TextEditorCursorStyle.Line and RenderLineNumbersType.On; the app has no per-editor options yet.
const OPTIONS = {tabSize: 4, indentSize: 4, originalIndentSize: 'tabSize' as const, insertSpaces: true, cursorStyle: 1, lineNumbers: 1};
const START: Range = {startLine: 1, startColumn: 1, endLine: 1, endColumn: 1};

// Wire values of TabInputKind.TextInput and TabModelOperationKind; the vendor const enums do not load here.
const TEXT_INPUT = 1;
const TAB_OPEN = 0;
const TAB_CLOSE = 1;
const TAB_UPDATE = 2;
const GROUP_ID = 1;

/** The shown document, as the uri key the extension host knows it by. */
let editor: {uri: string} | undefined;
// shortcut: tabs are the files the app showed, in first-shown order; tabs never shown (restored, untitled) and
// the app's tab order are unknown here, and a restarted sidecar starts empty until the app shows or dirties a
// file again; upgrade when the app sends its tab list.
const tabs: string[] = [];
const dirty = new Set<string>();
let activeTab: string | undefined;
let tabsRpc: RPCProtocol | undefined;
let untitledCount = 0;
/** Content provider handle -> the scheme it serves. */
const contentProviders = new Map<number, string>();
const waiters = new Set<{uri: string; resolve: () => void}>();

const toIRange = (r: Range): IRange => ({startLineNumber: r.startLine, startColumn: r.startColumn, endLineNumber: r.endLine, endColumn: r.endColumn});
const toSelection = (r: Range): ISelection => ({selectionStartLineNumber: r.startLine, selectionStartColumn: r.startColumn, positionLineNumber: r.endLine, positionColumn: r.endColumn});
const fromIRange = (r: IRange): Range => ({startLine: r.startLineNumber, startColumn: r.startColumn, endLine: r.endLineNumber, endColumn: r.endColumn});
// shortcut: the selection direction (anchor before or after the cursor) is lost, the app takes a range.
const fromSelection = (s: ISelection): Range => {
  const forward = s.selectionStartLineNumber < s.positionLineNumber || (s.selectionStartLineNumber === s.positionLineNumber && s.selectionStartColumn <= s.positionColumn);
  const [a, b] = forward
    ? [[s.selectionStartLineNumber, s.selectionStartColumn], [s.positionLineNumber, s.positionColumn]]
    : [[s.positionLineNumber, s.positionColumn], [s.selectionStartLineNumber, s.selectionStartColumn]];
  return {startLine: a[0], startColumn: a[1], endLine: b[0], endColumn: b[1]};
};

export function isEditorMessage(type: unknown): boolean {
  return typeof type === 'string' && MESSAGES.has(type);
}

/** True when id is the editor shown now. */
export const isShownEditor = (id: string): boolean => id === EDITOR_ID && editor !== undefined;

function removeEditor(rpc: RPCProtocol): void {
  editor = undefined;
  clearDecorations();
  rpc.getProxy(ExtHostContext.ExtHostDocumentsAndEditors).$acceptDocumentsAndEditorsDelta({removedEditors: [EDITOR_ID], newActiveEditor: null});
}

const tabDto = (key: string) => {
  const uri = URI.parse(key);
  return {id: key, label: uri.path.slice(uri.path.lastIndexOf('/') + 1), input: {kind: TEXT_INPUT, uri}, isActive: key === activeTab, isPinned: false, isPreview: false, isDirty: dirty.has(key)};
};

function tabOperation(rpc: RPCProtocol, kind: number, key: string, index: number): void {
  rpc.getProxy(ExtHostContext.ExtHostEditorTabs).$acceptTabOperation({kind, index, tabDto: tabDto(key), groupId: GROUP_ID} as never);
}

/** Gives the extension host its one tab group (once per connection), with the tabs known so far. */
export function startTabs(rpc: RPCProtocol): void {
  if (tabsRpc !== rpc) {
    tabsRpc = rpc;
    rpc.getProxy(ExtHostContext.ExtHostEditorTabs).$acceptEditorTabModel([{isActive: true, viewColumn: 0, groupId: GROUP_ID, tabs: tabs.map(tabDto)}] as never);
  }
}

// $acceptEditorTabModel fires only onDidChangeTabGroups, so changes go out as tab operations.
function activateTab(rpc: RPCProtocol, key: string | undefined): void {
  if (key === activeTab) {
    return;
  }
  const previous = activeTab;
  activeTab = key;
  if (previous) {
    tabOperation(rpc, TAB_UPDATE, previous, tabs.indexOf(previous));
  }
  if (!key) {
    return;
  }
  if (tabs.includes(key)) {
    tabOperation(rpc, TAB_UPDATE, key, tabs.indexOf(key));
  } else {
    tabs.push(key);
    tabOperation(rpc, TAB_OPEN, key, tabs.length - 1);
  }
}

function closeTab(rpc: RPCProtocol, key: string): void {
  dirty.delete(key);
  const index = tabs.indexOf(key);
  if (key === activeTab) {
    activeTab = undefined;
  }
  if (index !== -1) {
    tabs.splice(index, 1);
    tabOperation(rpc, TAB_CLOSE, key, index);
  }
}

function setDirty(rpc: RPCProtocol, key: string, isDirty: boolean): void {
  if (dirty.has(key) === isDirty) {
    return;
  }
  dirty[isDirty ? 'add' : 'delete'](key);
  if (tabs.includes(key)) {
    tabOperation(rpc, TAB_UPDATE, key, tabs.indexOf(key));
  }
}

/** App -> sidecar messages of the contract. */
export function onEditorMessage(rpc: RPCProtocol, msg: EditorMessage): void {
  startTabs(rpc);
  if (msg.type === 'editor' && msg.uri === null) {
    // Editors before tabs, so a tab listener already sees the new activeTextEditor.
    if (editor) {
      removeEditor(rpc);
    }
    activateTab(rpc, undefined);
    return;
  }
  if (typeof msg.uri !== 'string') {
    return;
  }
  const key = URI.parse(msg.uri).toString();
  if (msg.type === 'editor') {
    showEditor(rpc, msg.uri, key, msg);
    activateTab(rpc, key);
  } else if (msg.type === 'documentClosed') {
    if (editor?.uri === key) {
      removeEditor(rpc);
    }
    if (isMirrored(msg.uri)) {
      rpc.getProxy(ExtHostContext.ExtHostDocumentsAndEditors).$acceptDocumentsAndEditorsDelta({removedDocuments: [URI.parse(msg.uri)]});
      forgetDocument(msg.uri);
    }
    closeTab(rpc, key);
  } else {
    if (msg.type === 'documentDirty') {
      setDirty(rpc, key, msg.dirty === true);
    }
    if (isMirrored(msg.uri)) {
      // The host throws on a document it does not know.
      const documents = rpc.getProxy(ExtHostContext.ExtHostDocuments);
      if (msg.type === 'documentDirty') {
        documents.$acceptDirtyStateChanged(URI.parse(msg.uri), msg.dirty === true);
      } else {
        documents.$acceptModelSaved(URI.parse(msg.uri));
      }
    }
  }
}

function showEditor(rpc: RPCProtocol, raw: string, key: string, msg: EditorMessage): void {
  const selections = msg.selection ? {selections: [toSelection(msg.selection)], source: 'keyboard'} : null;
  const visibleRanges = msg.visibleRange ? [toIRange(msg.visibleRange)] : null;
  if (editor?.uri === key) {
    rpc.getProxy(ExtHostContext.ExtHostEditors).$acceptEditorPropertiesChanged(EDITOR_ID, {options: null, selections: selections as never, visibleRanges});
    return;
  }
  if (!openDocument(rpc, raw)) {
    return;
  }
  clearDecorations();
  rpc.getProxy(ExtHostContext.ExtHostDocumentsAndEditors).$acceptDocumentsAndEditorsDelta({
    ...(editor ? {removedEditors: [EDITOR_ID]} : {}),
    addedEditors: [{
      id: EDITOR_ID,
      documentUri: URI.parse(raw),
      options: OPTIONS as never,
      selections: [toSelection(msg.selection ?? START)],
      visibleRanges: visibleRanges ?? [],
      editorPosition: 0,
    }],
    newActiveEditor: EDITOR_ID,
  });
  editor = {uri: key};
  for (const w of [...waiters]) {
    if (w.uri === key) {
      w.resolve();
    }
  }
}

/** Resolves true when the editor for uri arrives, false after EDITOR_WAIT_MS. */
function waitForEditor(uri: string): Promise<boolean> {
  return new Promise(resolve => {
    const waiter = {uri, resolve: () => {
      clearTimeout(timer);
      waiters.delete(waiter);
      resolve(true);
    }};
    const timer = setTimeout(() => {
      waiters.delete(waiter);
      resolve(false);
    }, EDITOR_WAIT_MS);
    timer.unref?.();
    waiters.add(waiter);
  });
}

// shortcut: placeholders keep their default text and the cursor is not placed on $0; real snippet
// expansion (vendor SnippetParser) comes with the snippet controller.
const stripPlaceholders = (template: string) => template.replace(/\$\{\d+:([^}]*)\}|\$\{\d+\}|\$\d+/g, '$1');

export function editorHandlers(ask: Ask, getRpc: () => RPCProtocol | undefined, log: (text: string) => void): MainThreadHandlers {
  const failure = (what: string, err: unknown) => log(`${what} failed: ${err instanceof Error ? err.message : String(err)}`);
  const applyEdits = async (id: string, edits: {range: IRange; text: string | null}[]) => {
    if (id !== EDITOR_ID || !editor) {
      return false;
    }
    try {
      const args = {uri: editor.uri, edits: edits.map(e => ({range: fromIRange(e.range), text: e.text ?? ''}))};
      const ok = (await ask('applyEdits', args, QUICK_TIMEOUT_MS)) === true;
      // The app streams the new text later; mirror it now so editor.edit() then getText() reads the result.
      const text = mirroredText(args.uri);
      const rpc = getRpc();
      if (ok && text !== undefined && rpc) {
        syncDocument(rpc, args.uri, applyTextEdits(text, args.edits));
      }
      return ok;
    } catch (err) {
      failure('applyEdits', err);
      return false;
    }
  };
  const select = async (id: string, selection: Range, reveal: boolean) => {
    if (id !== EDITOR_ID || !editor) {
      return;
    }
    try {
      await ask('setSelection', {uri: editor.uri, selection, reveal}, QUICK_TIMEOUT_MS);
    } catch (err) {
      failure('setSelection', err);
    }
  };
  const none = () => undefined;
  return {
    'MainThreadDocuments.$tryOpenDocument': async (resource: UriComponents) => {
      const uri = URI.revive(resource);
      const rpc = getRpc();
      if (isMirrored(uri.toString())) {
        return uri;
      }
      const provider = [...contentProviders].find(([, scheme]) => scheme === uri.scheme);
      if (provider && rpc) {
        const text = await rpc.getProxy(ExtHostContext.ExtHostDocumentContentProviders).$provideTextDocumentContent(provider[0], uri);
        if (typeof text !== 'string') {
          throw new Error(`Cannot open ${uri.toString()}: the provider returned no text`);
        }
        syncDocument(rpc, uri.toString(), text);
        return uri;
      }
      if (uri.scheme !== 'file') {
        throw new Error(`Cannot open ${uri.toString()}: the ${uri.scheme} scheme is not supported yet`);
      }
      if (!rpc || !openDocument(rpc, uri.toString())) {
        throw new Error(`Cannot open ${uri.fsPath}`);
      }
      return uri;
    },
    'MainThreadDocumentContentProviders.$registerTextContentProvider': (handle: number, scheme: string) => {
      contentProviders.set(handle, scheme);
    },
    'MainThreadDocumentContentProviders.$unregisterTextContentProvider': (handle: number) => {
      contentProviders.delete(handle);
    },
    'MainThreadDocumentContentProviders.$onVirtualDocumentChange': (resource: UriComponents, value: string) => {
      const key = URI.revive(resource).toString();
      const rpc = getRpc();
      if (rpc && isMirrored(key)) {
        syncDocument(rpc, key, value);
      }
    },
    'MainThreadDocuments.$tryCreateDocument': (options?: {language?: string; content?: string}) => {
      const rpc = getRpc();
      if (!rpc) {
        throw new Error('extension host not ready');
      }
      let uri: URI;
      do {
        uri = URI.from({scheme: 'untitled', path: `Untitled-${++untitledCount}`});
      } while (isMirrored(uri.toString()));
      syncDocument(rpc, uri.toString(), options?.content ?? '', undefined, options?.language);
      return uri;
    },
    'MainThreadDocuments.$trySaveDocument': async (resource: UriComponents) => {
      try {
        return (await ask('saveDocument', {uri: URI.revive(resource).toString()}, QUICK_TIMEOUT_MS)) === true;
      } catch (err) {
        failure('saveDocument', err);
        return false;
      }
    },
    'MainThreadTextEditors.$tryShowTextDocument': async (resource: UriComponents, options: {selection?: IRange; preserveFocus?: boolean}) => {
      const uri = URI.revive(resource).toString();
      await ask('showDocument', {uri, selection: options?.selection && fromIRange(options.selection), preserveFocus: options?.preserveFocus}, SHOW_TIMEOUT_MS);
      return editor?.uri === uri || (await waitForEditor(uri)) ? EDITOR_ID : undefined;
    },
    'MainThreadTextEditors.$tryApplyEdits': (id: string, _version: number, edits: {range: IRange; text: string | null}[]) => applyEdits(id, edits),
    'MainThreadTextEditors.$trySetSelections': (id: string, selections: ISelection[]) =>
      selections.length ? select(id, fromSelection(selections[0]), false) : undefined,
    // shortcut: setSelection is the only app call, so a reveal also selects the range.
    'MainThreadTextEditors.$tryRevealRange': (id: string, range: IRange) => select(id, fromIRange(range), true),
    'MainThreadTextEditors.$tryInsertSnippet': (id: string, _version: number, template: string, ranges: readonly IRange[]) =>
      applyEdits(id, ranges.map(range => ({range, text: stripPlaceholders(template)}))),
    // Options are a later unit.
    'MainThreadTextEditors.$trySetOptions': none,
  };
}
