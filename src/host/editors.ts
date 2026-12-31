/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// A1 editor model, app side: sidecar requests (showDocument, applyEdits, setSelection, saveDocument)
// and the events the app sends the sidecar (editor, documentClosed, documentDirty, documentSaved).

import {getEditorBridge} from '../services/editorBridge';
import {useEditorTabs} from '../ui/useEditorTabs';
import {parseRange, type RangeDTO, type TextEditDTO} from '../ui/monaco/protocol';
import {executeCommand} from './commands';
import {isUserSettingsUri, refuseUserSettings} from './configuration';
import {sendEditorEvent} from './extHost';
import {read} from './files';
import {baseStat} from './hotExit';
import {hasScripts, pageOf, pageScripts, type PageScripts} from './pageScripts';
import {isUntitled, saveActive} from './workingCopy';
import {toFileUri} from './workspace';
import {OPEN_FILE_COMMAND_ID} from './workbench';

export const EDITOR_THROTTLE_MS = 150;

/** `diff`: the id of the extension's comparison on screen; its uri is null. */
type EditorEvent = {uri: string | null; diff?: string; selection?: RangeDTO; visibleRange?: RangeDTO};

let pending: EditorEvent | null = null;
/** The last selection the editor reported, for "Search in Files". */
let latest: EditorEvent | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const sentDirty = new Map<string, boolean>();

const wireUri = (uri: string | null) =>
  uri && !isUntitled(uri) && !isUserSettingsUri(uri) ? toFileUri(uri) : null;

function flushEditor(): void {
  clearTimeout(timer);
  timer = undefined;
  if (pending) {
    sendEditorEvent({type: 'editor', ...pending});
    pending = null;
  }
}

/** Selection events come in bursts: the last one goes out once per 150 ms. A tab change (`now`) goes out at once. */
export function publishEditor(event: EditorEvent, now = false): void {
  pending = {...event, uri: wireUri(event.uri)};
  latest = pending;
  if (now) {
    flushEditor();
  } else {
    timer ??= setTimeout(flushEditor, EDITOR_THROTTLE_MS);
  }
}

/** The words selected on one line of the editor, else ''. */
export async function selectedText(): Promise<string> {
  const {uri, selection} = latest ?? {uri: null, selection: undefined};
  const tab = uri ? findTab(uri) : null;
  if (!tab || !selection || selection.startLine !== selection.endLine || selection.startColumn === selection.endColumn) {
    return '';
  }
  const text = useEditorTabs.getState().dirty[tab]?.text ?? (await read(tab)).text;
  const line = text.replace(/^\uFEFF/, '').split('\n')[selection.startLine - 1] ?? '';
  const [from, to] = [selection.startColumn, selection.endColumn].sort((a, b) => a - b);
  return line.replace(/\r$/, '').slice(from - 1, to - 1);
}

/** Sends the flag only when it differs from the last one the sidecar got. */
export function publishDirty(uri: string, dirty: boolean): void {
  const file = wireUri(uri);
  if (file && (sentDirty.get(file) ?? false) !== dirty) {
    sentDirty.set(file, dirty);
    sendEditorEvent({type: 'documentDirty', uri: file, dirty});
  }
}

export function publishSaved(uri: string): void {
  const file = wireUri(uri);
  if (file) {
    sendEditorEvent({type: 'documentSaved', uri: file});
  }
}

/** Every tab that disappears from the store (close, delete, rename, workspace switch) closes its document. */
export function watchEditorTabs(): () => void {
  return useEditorTabs.subscribe((state, prev) => {
    for (const tab of prev.tabs) {
      const file = wireUri(tab.uri);
      if (file && !state.tabs.some(t => t.uri === tab.uri)) {
        sentDirty.delete(file);
        sendEditorEvent({type: 'documentClosed', uri: file});
      }
    }
  });
}

const safeDecode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** The open tab (in the app's uri form) that shows the file:// uri. */
function findTab(fileUri: string): string | null {
  const wanted = safeDecode(fileUri);
  const tab = useEditorTabs
    .getState()
    .tabs.find(t => !isUntitled(t.uri) && safeDecode(toFileUri(t.uri)) === wanted);
  return tab?.uri ?? null;
}

function parseUri(args: unknown): string {
  const uri = (args as {uri?: unknown} | null)?.uri;
  if (typeof uri !== 'string' || !uri.startsWith('file://')) {
    throw new Error('bad uri');
  }
  refuseUserSettings(uri);
  return uri;
}

function parseSelection(raw: unknown): RangeDTO {
  const range = parseRange(raw);
  if (!range) {
    throw new Error('bad range');
  }
  return range;
}

function parseEdits(args: unknown): TextEditDTO[] {
  const edits = (args as {edits?: unknown} | null)?.edits;
  if (!Array.isArray(edits)) {
    throw new Error('bad edits');
  }
  return edits.map(edit => {
    const text = (edit as {text?: unknown} | null)?.text;
    if (typeof text !== 'string') {
      throw new Error('bad edit text');
    }
    return {range: parseSelection((edit as {range?: unknown}).range), text};
  });
}

function offsetAt(text: string, starts: number[], line: number, column: number): number {
  if (line > starts.length) {
    return text.length;
  }
  const start = starts[line - 1];
  const hasBreak = line < starts.length;
  let end = hasBreak ? starts[line] - 1 : text.length;
  if (hasBreak && end > start && text[end - 1] === '\r') {
    end -= 1;
  }
  return Math.min(start + column - 1, end);
}

/** Edits address the text before the call; applying the last one first keeps the earlier offsets valid. */
export function applyEditsToText(text: string, edits: TextEditDTO[]): string {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
    starts.push(i + 1);
  }
  const spans = edits.map(({range, text: replacement}, index) => {
    const a = offsetAt(text, starts, range.startLine, range.startColumn);
    const b = offsetAt(text, starts, range.endLine, range.endColumn);
    return {start: Math.min(a, b), end: Math.max(a, b), replacement, index};
  });
  spans.sort((x, y) => y.start - x.start || y.index - x.index);
  return spans.reduce((out, s) => out.slice(0, s.start) + s.replacement + out.slice(s.end), text);
}

export async function showDocumentRequest(args: unknown): Promise<boolean> {
  const uri = parseUri(args);
  const raw = (args as {selection?: unknown}).selection;
  const selection = raw === undefined ? undefined : parseSelection(raw);
  // shortcut: preserveFocus is ignored (the page focuses on load), upgrade when focus matters.
  await executeCommand(OPEN_FILE_COMMAND_ID, [uri, 0]);
  if (!findTab(uri)) {
    throw new Error('file did not open');
  }
  if (selection) {
    getEditorBridge().select(selection, true);
  }
  return true;
}

/** Answers what the user must still do before the page is whole (`brcode preview`). It never asks them by itself. */
export async function previewFileRequest(args: unknown): Promise<PageScripts> {
  const uri = parseUri(args);
  await getEditorBridge().preview(uri);
  const tab = findTab(uri);
  const page = tab && pageOf(tab);
  if (!page) {
    throw new Error('file did not open');
  }
  return hasScripts((await read(tab)).text) ? pageScripts(page.root, page.file) : 'allowed';
}

export async function applyEditsRequest(args: unknown): Promise<boolean> {
  const uri = parseUri(args);
  const edits = parseEdits(args);
  const tab = findTab(uri);
  if (!tab) {
    return false;
  }
  const bridge = getEditorBridge();
  const group = bridge.shownGroupOf(tab);
  if (group !== null) {
    bridge.applyEdits(edits, group);
    return true;
  }
  const tabs = useEditorTabs.getState();
  const text = tabs.dirty[tab]?.text ?? (await read(tab)).text;
  tabs.setText(tab, applyEditsToText(text, edits));
  publishDirty(tab, true);
  return true;
}

export async function setSelectionRequest(args: unknown): Promise<boolean> {
  const uri = parseUri(args);
  const selection = parseSelection((args as {selection?: unknown}).selection);
  const tab = findTab(uri);
  const bridge = getEditorBridge();
  const group = tab ? bridge.shownGroupOf(tab) : null;
  if (!tab || group === null) {
    return false;
  }
  bridge.select(selection, (args as {reveal?: unknown}).reveal === true, group);
  return true;
}

export async function saveDocumentRequest(args: unknown): Promise<boolean> {
  const tab = findTab(parseUri(args));
  if (!tab) {
    return false;
  }
  const bridge = getEditorBridge();
  const group = bridge.shownGroupOf(tab);
  if (group !== null) {
    return bridge.saveActive(group);
  }
  const tabs = useEditorTabs.getState();
  const before = tabs.dirty[tab];
  if (!before) {
    return true;
  }
  if (tabs.stale[tab]) {
    return false;
  }
  const result = await saveActive({uri: tab, text: before.text});
  if (!result.ok || result.conflict) {
    return false;
  }
  tabs.saveDone(tab, before.text, before, await baseStat(tab));
  publishDirty(tab, false);
  publishSaved(tab);
  return true;
}
