/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {EditorTheme} from '../../host/themes';
import {MODIFIERS, type Modifier} from '../keyboard/keys';

export type MarkerSeverity = 'error' | 'warning' | 'info' | 'hint';

export type MarkerDTO = {
  severity: MarkerSeverity;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  message: string;
  source?: string;
};

export type CompletionDTO = {
  label: string;
  kind?: string;
  insertText: string;
  detail?: string;
  /** insertText is snippet syntax ($1, ${1:x}); Monaco expands it with InsertAsSnippet. */
  snippet?: boolean;
};

/** Editor group of a split page; a message without one means group 0. */
export type Group = 0 | 1;

/** The buffer and versionId a save reply was taken at; echoed in saveResult (#1). Never a save target. */
export type SaveAck = {uri?: string; versionId?: number; group?: Group};

/** 1-based range; the same shape as the A1 editor-model contract. */
export type RangeDTO = {startLine: number; startColumn: number; endLine: number; endColumn: number};

export type TextEditDTO = {range: RangeDTO; text: string};

/** One code action for the app's pick list: `handle`, `cacheId` and `index` name it for applyCodeAction. */
export type CodeActionDTO = {
  title: string;
  kind?: string;
  isPreferred?: boolean;
  handle: number;
  cacheId: number;
  index: number;
};

export type CodeActionKind = 'quickfix' | 'refactor';

/** Language features the page asks the extension host for, besides completion. */
export const FEATURE_NAMES = [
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
] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];

/** A request body: `handle` names the provider; `uri`, `text` and `versionId` flush the buffer first (KTD9). */
export type FeatureArgs = {handle: number; uri?: string; text?: string; versionId?: number} & Record<string, unknown>;

/** One provider the extension host registered; the page mirrors it as a Monaco provider for each language. */
export type ProviderDTO = {
  handle: number;
  kind: 'formatDocument' | 'formatRange' | 'formatOnType' | 'rename' | 'signatureHelp' | 'codeAction' | 'references' | 'documentHighlight' | 'documentSymbol' | 'foldingRange' | 'documentLink' | 'inlayHint' | 'codeLens' | 'selectionRange' | 'inlineCompletion' | 'semanticTokens';
  /** Monaco language ids; '*' covers every language. */
  languages: string[];
  /** On-type formatting and signature help trigger characters. */
  triggers?: string[];
  retriggers?: string[];
  /** Code action kinds the provider may return. */
  kinds?: string[];
  /** Semantic tokens: the names the encoded token numbers index into. */
  legend?: {tokenTypes: string[]; tokenModifiers: string[]};
};

/** One extension decoration type with the ranges it marks; `options` is the vendor IDecorationRenderOptions. */
export type DecorationDTO = {
  key: string;
  options: Record<string, unknown>;
  ranges: {range: RangeDTO; renderOptions?: Record<string, unknown>}[];
};

/** One editor context-menu action for the toolbar's More list; the label is Monaco's. */
export type MenuActionDTO = {id: string; label: string};

/** brcode.keyboard.openOn: the gesture that opens a hidden keyboard (R3). */
export type OpenOn = 'doubleTap' | 'singleTap';

type HostToWebMessage =
  // `uri` names the buffer for `bufferText`; `dirty` restores a hot-exit buffer as unsaved.
  // `focus: false` loads without taking editor focus (a group filled in the background).
  | {type: 'load'; text: string; language?: string; uri?: string; dirty?: boolean; focus?: boolean}
  | {type: 'saveRequest'}
  // `uri`/`versionId` echo the save reply's SaveAck; the page stays dirty if either moved on.
  | {type: 'saveResult'; ok: boolean; error?: string; uri?: string; versionId?: number}
  // The active buffer was renamed (rename, untitled save-as): later bufferText uses this uri.
  | {type: 'bufferUri'; uri: string}
  | {type: 'find'}
  | {type: 'action'; id: string}
  // Selection toolbar: the page answers with `selectionText`; `cut` comes back unchanged.
  | {type: 'getSelectionText'; cut: boolean; line?: boolean}
  // Paste: replaces the selection with the app's clipboard text.
  | {type: 'insertText'; text: string}
  // Quick Fix / Refactor in the app's pick list: the page answers with a `codeActions` message.
  | {type: 'codeActions'; only: CodeActionKind; requestId: number}
  | {type: 'replace'}
  | {type: 'goto'; line: number}
  | {type: 'wrap'; enabled: boolean}
  | {type: 'font'; size: number}
  // Monaco editor options (per layout mode and user settings), applied with updateOptions.
  | {type: 'options'; options: Record<string, unknown>}
  | {type: 'diagnostics'; items: MarkerDTO[]}
  | {type: 'completions'; items: CompletionDTO[]; requestId: number}
  // The full provider list; the page replaces the Monaco providers it registered from the last one.
  | {type: 'providers'; items: ProviderDTO[]}
  | {type: 'featureResult'; requestId: number; result: unknown}
  | {type: 'breakpoints'; lines: number[]}
  // false: the soft keyboard was dismissed, keep the focus without it. true: allow it; the page answers `keyboardAllowed`.
  // passive: the keyboard is already up, so no refocus and no answer.
  | {type: 'keyboard'; allowed: boolean; passive?: boolean}
  | {type: 'openOn'; value: OpenOn}
  // Shortcuts of the app, as `ctrl+shift+p`: the page hands them over instead of giving them to Monaco.
  | {type: 'appChords'; chords: string[]}
  // Ctrl, Alt or Shift is on in the extra keys bar: the next typed key comes back as `chord`. `locked`: every key does.
  | {type: 'modifiers'; held: boolean; locked: boolean}
  // The editor was resized (keyboard inset, panel clamp): scroll the caret back into view (KTD14).
  | {type: 'revealCaret'}
  // Extra-keys bar: a DOM KeyboardEvent.key name ('Tab', 'ArrowLeft', '{') with the held modifiers.
  // `text`: typed as it is, however long. Unknown names are ignored.
  | {type: 'key'; key: string; mods?: ('ctrl' | 'alt' | 'shift')[]; text?: boolean}
  // SCM diff (U5): an inline read-only diff over the buffer; `diffClose` or the next `load` ends it.
  | {type: 'diff'; original: string; modified: string; language?: string}
  | {type: 'diffClose'}
  // A1: the extension host edits the buffer (one undoable edit) or moves the selection.
  | {type: 'applyEdits'; edits: TextEditDTO[]; saved?: boolean}
  | {type: 'setSelection'; range: RangeDTO; reveal: boolean}
  // The full decoration set of the shown document; the page replaces what it drew.
  | {type: 'decorations'; items: DecorationDTO[]}
  // The colour theme: every VS Code colour, and the Monaco theme that gives the syntax colours.
  | {type: 'theme'; theme: EditorTheme};

export type HostToWeb =
  | (HostToWebMessage & {group?: Group})
  // Show or hide the second editor. `fraction` is group 0's share of the width left after the fixed gap.
  // Hiding with `keep: 1` moves group 1's buffer into group 0 first.
  | {type: 'split'; enabled: boolean; fraction?: number; keep?: Group};

export type CompletePosition = {line: number; column: number; uri?: string; text?: string; versionId?: number};

type WebToHostMessage =
  | {type: 'ready'}
  | {type: 'dirty'; dirty: boolean}
  | ({type: 'text'; text: string} & SaveAck)
  | {type: 'cursor'; line: number; column: number}
  | {type: 'selection'; selection: RangeDTO; visibleRange?: RangeDTO}
  // Where the app draws the selection toolbar: top and bottom of the selection in page px.
  | {type: 'selectionMenu'; hide: true}
  | {type: 'selectionMenu'; top: number; bottom: number; hasSelection: boolean; actions: MenuActionDTO[]}
  | {type: 'selectionText'; text: string; cut: boolean}
  // The position carries the buffer (uri, text, versionId) so the request sees what was typed (U7).
  | {type: 'complete'; requestId: number; position: CompletePosition}
  | {type: 'feature'; requestId: number; name: FeatureName; args: FeatureArgs}
  | {type: 'toggleBreakpoint'; line: number}
  | {type: 'codeActions'; requestId: number; items: CodeActionDTO[]}
  // A tap in the editor while the WebView lacks Android focus (it cannot raise the keyboard).
  | {type: 'requestFocus'}
  // The textarea accepts the soft keyboard again: the app can show it.
  | {type: 'keyboardAllowed'}
  // Any tap while a physical keyboard keeps the keyboard closed.
  | {type: 'physicalTap'}
  // A double tap with the keyboard hidden.
  | {type: 'openKeyboard'}
  /** A double tap while the keyboard is up (openOn doubleTap): the inverse of openKeyboard. */
  | {type: 'closeKeyboard'}
  /** A single tap that left the keyboard down (openOn doubleTap); y in page px. */
  | {type: 'tapHint'; y: number}
  // Monaco's text input gained or lost focus; the extra-keys row shows only while focused (U7).
  | {type: 'focus'; focused: boolean}
  // A key typed while a modifier of the extra keys bar was on, or (with `mods`) an app shortcut of a hardware keyboard; it was not inserted.
  | {type: 'chord'; key: string; mods?: Modifier[]}
  // Debounced full text of a dirty model; versionId increases on every change (KTD9).
  | {type: 'bufferText'; uri: string; text: string; versionId: number}
  // The text after edits that are already on disk (applyEdits with `saved`): the model stays clean.
  | {type: 'savedText'; uri: string; text: string; versionId: number};

/** Every page event names the group it came from; `focusGroup` says an editor gained focus. */
export type WebToHost = (WebToHostMessage & {group?: Group}) | {type: 'focusGroup'; group: Group};

export const parseGroup = (raw: unknown): Group | undefined => (raw === 0 || raw === 1 ? raw : undefined);

export function parseRange(raw: unknown): RangeDTO | null {
  const r = raw as Partial<Record<keyof RangeDTO, unknown>> | null;
  const keys = ['startLine', 'startColumn', 'endLine', 'endColumn'] as const;
  if (!r || typeof r !== 'object' || !keys.every(k => Number.isInteger(r[k]) && (r[k] as number) > 0)) {
    return null;
  }
  return {startLine: r.startLine as number, startColumn: r.startColumn as number, endLine: r.endLine as number, endColumn: r.endColumn as number};
}

export function parseWebMessage(raw: string): WebToHost | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const message = parsed && typeof parsed === 'object' && 'type' in parsed ? parseTyped(parsed) : null;
    const group = parseGroup((parsed as {group?: unknown} | null)?.group);
    if (message?.type === 'focusGroup') {
      return group === undefined ? null : {type: 'focusGroup', group};
    }
    return message && group !== undefined ? {...message, group} : message;
  } catch {
    return null;
  }
}

function parseTyped(parsed: object): WebToHostMessage | {type: 'focusGroup'} | null {
  const msg = parsed as {
    type: string;
    dirty?: boolean;
    focused?: boolean;
    text?: string;
    uri?: string;
    line?: number;
    column?: number;
    y?: number;
    requestId?: number;
    versionId?: number;
    position?: {line?: number; column?: number; uri?: unknown; text?: unknown; versionId?: unknown};
  };
  if (msg.type === 'ready') {
    return {type: 'ready'};
  }
  if (msg.type === 'dirty' && typeof msg.dirty === 'boolean') {
    return {type: 'dirty', dirty: msg.dirty};
  }
  if (msg.type === 'savedText' && typeof msg.text === 'string' && typeof msg.uri === 'string' && Number.isInteger(msg.versionId)) {
    return {type: 'savedText', uri: msg.uri, text: msg.text, versionId: msg.versionId as number};
  }
  if (msg.type === 'text' && typeof msg.text === 'string') {
    return {
      type: 'text',
      text: msg.text,
      ...(typeof msg.uri === 'string' ? {uri: msg.uri} : {}),
      ...(Number.isInteger(msg.versionId) ? {versionId: msg.versionId} : {}),
    };
  }
  if (msg.type === 'cursor' && typeof msg.line === 'number' && typeof msg.column === 'number') {
    return {type: 'cursor', line: msg.line, column: msg.column};
  }
  if (msg.type === 'selection') {
    const selection = parseRange((msg as {selection?: unknown}).selection);
    const visibleRange = parseRange((msg as {visibleRange?: unknown}).visibleRange);
    return selection ? {type: 'selection', selection, ...(visibleRange ? {visibleRange} : {})} : null;
  }
  if (msg.type === 'selectionMenu') {
    const {hide, top, bottom, hasSelection, actions} = msg as Record<string, unknown>;
    if (hide === true) {
      return {type: 'selectionMenu', hide: true};
    }
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || typeof hasSelection !== 'boolean' || !Array.isArray(actions)) {
      return null;
    }
    const valid = actions.filter((a): a is MenuActionDTO => !!a && typeof a.id === 'string' && typeof a.label === 'string');
    return {type: 'selectionMenu', top: top as number, bottom: bottom as number, hasSelection, actions: valid};
  }
  if (msg.type === 'selectionText' && typeof msg.text === 'string') {
    return {type: 'selectionText', text: msg.text, cut: (msg as {cut?: unknown}).cut === true};
  }
  if (
    msg.type === 'complete' &&
    typeof msg.requestId === 'number' &&
    msg.position &&
    typeof msg.position.line === 'number' &&
    typeof msg.position.column === 'number'
  ) {
    return {
      type: 'complete',
      requestId: msg.requestId,
      position: {
        line: msg.position.line,
        column: msg.position.column,
        ...(typeof msg.position.uri === 'string' ? {uri: msg.position.uri} : {}),
        ...(typeof msg.position.text === 'string' ? {text: msg.position.text} : {}),
        ...(Number.isInteger(msg.position.versionId) ? {versionId: msg.position.versionId as number} : {}),
      },
    };
  }
  const {name, args} = msg as {name?: unknown; args?: Partial<FeatureArgs>};
  if (
    msg.type === 'feature' &&
    typeof msg.requestId === 'number' &&
    FEATURE_NAMES.includes(name as FeatureName) &&
    args &&
    typeof args === 'object' &&
    Number.isInteger(args.handle)
  ) {
    return {type: 'feature', requestId: msg.requestId, name: name as FeatureName, args: args as FeatureArgs};
  }
  const {items} = msg as {items?: unknown};
  if (msg.type === 'codeActions' && typeof msg.requestId === 'number' && Array.isArray(items)) {
    const valid = items.filter(
      (i): i is CodeActionDTO =>
        !!i && typeof i.title === 'string' && Number.isInteger(i.handle) && Number.isInteger(i.cacheId) && Number.isInteger(i.index),
    );
    return {type: 'codeActions', requestId: msg.requestId, items: valid};
  }
  if (msg.type === 'toggleBreakpoint' && typeof msg.line === 'number') {
    return {type: 'toggleBreakpoint', line: msg.line};
  }
  if (msg.type === 'requestFocus') {
    return {type: 'requestFocus'};
  }
  if (msg.type === 'physicalTap') {
    return {type: 'physicalTap'};
  }
  if (msg.type === 'chord' && typeof (msg as {key?: unknown}).key === 'string') {
    const {key, mods} = msg as unknown as {key: string; mods?: unknown};
    return {type: 'chord', key, ...(Array.isArray(mods) ? {mods: MODIFIERS.filter(m => mods.includes(m))} : {})};
  }
  if (msg.type === 'keyboardAllowed') {
    return {type: 'keyboardAllowed'};
  }
  if (msg.type === 'openKeyboard') {
    return {type: 'openKeyboard'};
  }
  if (msg.type === 'closeKeyboard') {
    return {type: 'closeKeyboard'};
  }
  if (msg.type === 'tapHint' && typeof msg.y === 'number' && Number.isFinite(msg.y)) {
    return {type: 'tapHint', y: msg.y};
  }
  if (msg.type === 'focus' && typeof msg.focused === 'boolean') {
    return {type: 'focus', focused: msg.focused};
  }
  if (
    msg.type === 'bufferText' &&
    typeof msg.uri === 'string' &&
    typeof msg.text === 'string' &&
    Number.isInteger(msg.versionId)
  ) {
    return {type: 'bufferText', uri: msg.uri, text: msg.text, versionId: msg.versionId as number};
  }
  if (msg.type === 'focusGroup') {
    return {type: 'focusGroup'};
  }
  return null;
}

/** Extension webviews: focus, blur and keyboard taps, posted by WEBVIEW_FOCUS_JS; never forwarded to the extension. */
export type WebviewFocusMessage = {brcodeKeyboardFocus: boolean} | {brcodeKeyboardTap: true};

// A focusout with a relatedTarget only moves the focus inside the page.
// A field focused with no recent pointerdown on it (autofocus, script) gets inputmode none; a click restores it.
// click, not pointerdown, restores: a scroll that starts on a field must not open the keyboard.
export const WEBVIEW_FOCUS_JS =
  "(function(){var post=function(m){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m));};" +
  "var field=function(e){var t=e.composedPath?e.composedPath()[0]:e.target;" +
  "while(t&&!(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.isContentEditable)){t=t.parentElement;}return t;};" +
  "var flag=function(n){try{return !!window.top[n];}catch(e){return !!window[n];}};" +
  "var physical=function(){return flag('brcodePhysical');};var shut=function(){return physical()&&!flag('brcodeKeyboardUp');};" +
  "var hold=function(t){if(t.inputMode!=='none'){t.brcodeInputMode=t.inputMode||'';t.inputMode='none';}};" +
  "document.addEventListener('pointerdown',function(e){var t=field(e);if(t){t.brcodeDown=Date.now();if(shut()){hold(t);}}},true);" +
  "document.addEventListener('click',function(e){var t=field(e);" +
  "if(t&&physical()){post({brcodeKeyboardTap:true});}" +
  "else if(t&&t.brcodeInputMode!==undefined){t.inputMode=t.brcodeInputMode;delete t.brcodeInputMode;post({brcodeKeyboardTap:true});}},true);" +
  "document.addEventListener('focusin',function(e){var t=field(e);" +
  "if(t&&(shut()||!(Date.now()-t.brcodeDown<=1000))){hold(t);}post({brcodeKeyboardFocus:true});},true);" +
  "document.addEventListener('focusout',function(e){if(!e.relatedTarget){post({brcodeKeyboardFocus:false});}},true);})();true;";

/** The focus state or a keyboard tap in a webview message, or null when the message belongs to the extension. */
export function parseWebviewFocus(raw: string): boolean | 'tap' | null {
  try {
    const message = JSON.parse(raw) as {brcodeKeyboardFocus?: unknown; brcodeKeyboardTap?: unknown} | null;
    if (message?.brcodeKeyboardTap === true) {
      return 'tap';
    }
    return typeof message?.brcodeKeyboardFocus === 'boolean' ? message.brcodeKeyboardFocus : null;
  } catch {
    return null;
  }
}

export function encodeHostMessage(msg: HostToWeb): string {
  return JSON.stringify(msg);
}

/** Records `versionId` for `uri`; false when it is not newer than the last one seen. */
export function acceptBufferVersion(
  seen: Record<string, number>,
  uri: string,
  versionId: number,
): boolean {
  if (versionId <= (seen[uri] ?? -Infinity)) {
    return false;
  }
  seen[uri] = versionId;
  return true;
}
