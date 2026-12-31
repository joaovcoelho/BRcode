/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// U11: state of extension webviews (views and panels) fed by the sidecar webview* events (src/sidecar/webviews.ts).
// The UI reads it; src/host/webview.ts stays the fake until U19.

import {userActed} from '../services/panels';
import {toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {invokeMainThread} from './extHost';
import {listExtensions} from './extensions';
import {rewriteWebviewHtml} from './webview';
import type {SignalState} from './webviewSignals';

export type WebviewViewProviderDTO = {viewType: string; extensionId: string};
export type ExtWebviewDTO = {
  handle: string;
  kind: 'view' | 'panel' | 'custom';
  viewType: string;
  extensionId?: string;
  title: string;
  html: string;
  options?: unknown;
  /** The extension asked for its page to stay alive while hidden. */
  retain?: boolean;
  /** Grows each time the extension asks for the panel to be shown. */
  reveals?: number;
  signal?: SignalState;
};

const trimmed = (path: string) => path.replace(/\/+$/, '');

/**
 * Local folders a webview may load files from: its localResourceRoots, else its extension folder and the workspace.
 * A root outside every installed extension folder and the workspace is dropped (it could name the user settings folder).
 */
export function webviewRoots(dto: ExtWebviewDTO): string[] {
  const posixRoot = getPublishedIdentity()?.posixRoot;
  // A built-in extension is not in listExtensions; its custom editor provider names its folder.
  const builtin = [...editorProviders.values()].map(p => p.location);
  const allowed = [...listExtensions().map(e => toAbs(e.location)), ...builtin, posixRoot && toAbs(posixRoot)]
    .filter((p): p is string => !!p)
    .map(trimmed);
  const given = (dto.options as {localResourceRoots?: unknown} | undefined)?.localResourceRoots;
  const wanted = Array.isArray(given)
    ? given
        .filter((u): u is {scheme: string; path: string} => u?.scheme === 'file' && typeof u.path === 'string')
        .map(u => u.path)
    : [listExtensions().find(e => e.id === dto.extensionId)?.location, posixRoot]
        .filter((p): p is string => !!p)
        .map(toAbs);
  return wanted.filter(root => {
    const path = trimmed(root);
    return !path.split('/').includes('..') && allowed.some(base => path === base || path.startsWith(`${base}/`));
  });
}

const providers = new Map<string, WebviewViewProviderDTO>();
const editorProviders = new Map<string, {extensionId: string; location: string}>();
const webviews = new Map<string, ExtWebviewDTO>();
const listeners = new Set<() => void>();
const messageListeners = new Map<string, Set<(json: string) => void>>();
const queued = new Map<string, string[]>();
let seq = 0;
// Never reset: a late close for an old host's editor must not name one of the new host's.
let customSeq = 0;

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

/** What a session's page does: a message from the extension, or one the user's use of the page caused. */
export type PageActivity = 'received' | 'acted';
const activityListeners = new Set<(handle: string, activity: PageActivity) => void>();

export function subscribePageActivity(fn: (handle: string, activity: PageActivity) => void): () => void {
  activityListeners.add(fn);
  return () => {
    activityListeners.delete(fn);
  };
}

const emitActivity = (handle: string, activity: PageActivity) => activityListeners.forEach(fn => fn(handle, activity));

/** Pages touched since they loaded: an untouched page's own messages are not the user's acts. */
const touched = new Set<string>();

export function markPageTouched(handle: string, isTouched = true): void {
  if (isTouched) {
    touched.add(handle);
  } else {
    touched.delete(handle);
  }
}

export function handleWebviewEvent(event: {type: string; [key: string]: unknown}): void {
  const handle = String(event.handle);
  const viewType = String(event.viewType);
  const extensionId = typeof event.extensionId === 'string' ? event.extensionId : undefined;
  switch (event.type) {
    case 'webviewViewProvider':
      providers.set(viewType, {viewType, extensionId: String(event.extensionId)});
      notify();
      break;
    case 'webviewCustomEditorProvider':
      editorProviders.set(viewType, {extensionId: String(event.extensionId), location: String(event.location)});
      break;
    case 'webviewViewProviderRemoved':
      providers.delete(viewType);
      notify();
      break;
    case 'webviewHtml': {
      const row = webviews.get(handle);
      if (row) {
        row.html = rewriteWebviewHtml(String(event.html));
        notify();
      }
      break;
    }
    case 'webviewOptions': {
      const row = webviews.get(handle);
      if (row) {
        row.options = event.options;
        notify();
      }
      break;
    }
    case 'webviewViewTitle':
    case 'webviewPanelTitle': {
      const row = webviews.get(handle);
      if (row && typeof event.title === 'string') {
        row.title = event.title;
        notify();
      }
      break;
    }
    case 'webviewMessage': {
      emitActivity(handle, 'received');
      const subscribed = messageListeners.get(handle);
      if (!subscribed || subscribed.size === 0) {
        const backlog = queued.get(handle) ?? [];
        backlog.push(String(event.message));
        queued.set(handle, backlog);
        break;
      }
      for (const fn of subscribed) {
        fn(String(event.message));
      }
      break;
    }
    case 'webviewPanelCreate':
      webviews.set(handle, {
        handle,
        kind: 'panel',
        viewType,
        extensionId,
        title: typeof event.title === 'string' ? event.title : viewType,
        html: '',
        options: event.options,
        retain: (event.panelOptions as {retainContextWhenHidden?: boolean} | undefined)?.retainContextWhenHidden === true,
      });
      notify();
      break;
    case 'webviewPanelDispose':
      webviews.delete(handle);
      messageListeners.delete(handle);
      queued.delete(handle);
      notify();
      break;
    case 'webviewIcon':
    case 'webviewBadge': {
      const row = webviews.get(handle);
      if (row) {
        const icon = typeof event.icon === 'string' ? event.icon : undefined;
        row.signal =
          event.type === 'webviewBadge'
            ? {...row.signal, badge: typeof event.badge === 'number' ? event.badge : undefined}
            : {...row.signal, icon, restIcon: row.signal?.restIcon ?? icon};
        if (inFront && handle === onScreen) {
          markSeen(row);
        }
        notify();
      }
      break;
    }
    case 'webviewPanelReveal': {
      const row = webviews.get(handle);
      if (row && (event.showOptions as {preserveFocus?: boolean} | undefined)?.preserveFocus !== true) {
        row.reveals = (row.reveals ?? 0) + 1;
        notify();
      }
      break;
    }
    // ponytail: show and description events are ignored until the UI has focus and subtitle slots.
    default:
      break;
  }
}

export function listWebviewViewProviders(): WebviewViewProviderDTO[] {
  return [...providers.values()].map(row => ({...row})).sort((a, b) => a.viewType.localeCompare(b.viewType));
}

export function listOpenViewWebviews(): ExtWebviewDTO[] {
  return [...webviews.values()].filter(row => row.kind === 'view').map(row => ({...row}));
}

export function listWebviewPanels(): ExtWebviewDTO[] {
  return [...webviews.values()].filter(row => row.kind === 'panel').map(row => ({...row}));
}

export function getExtWebview(handle: string): ExtWebviewDTO | undefined {
  const row = webviews.get(handle);
  return row ? {...row} : undefined;
}

export function subscribeExtWebviews(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function subscribeWebviewMessages(handle: string, fn: (json: string) => void): () => void {
  const set = messageListeners.get(handle) ?? new Set<(json: string) => void>();
  set.add(fn);
  messageListeners.set(handle, set);
  const backlog = queued.get(handle);
  queued.delete(handle);
  backlog?.forEach(json => fn(json));
  return () => {
    set.delete(fn);
  };
}

let resolving = 0;

/** True while a view was asked for and its page has not come. */
export const viewsResolving = (): boolean => resolving > 0;

export async function resolveWebviewView(viewType: string): Promise<string> {
  const handle = `view-${++seq}`;
  webviews.set(handle, {handle, kind: 'view', viewType, title: viewType, html: ''});
  notify();
  resolving++;
  try {
    if ((await invokeMainThread('resolveWebviewView', {viewType, handle})) === undefined) {
      throw new Error('the view did not open: the extension host did not answer');
    }
  } catch (error) {
    webviews.delete(handle);
    notify();
    throw error;
  } finally {
    resolving--;
  }
  return handle;
}

/** A file in an extension's custom editor (VS Code's custom_editor contribution); resolves to its page's handle. */
export async function openCustomEditor(viewType: string, path: string, title: string): Promise<string> {
  const handle = `custom-${++customSeq}`;
  // Before the call: the extension sets the page's options and html while it resolves.
  webviews.set(handle, {handle, kind: 'custom', viewType, title, html: ''});
  notify();
  try {
    if ((await invokeMainThread('openCustomEditor', {viewType, handle, path, title})) === undefined) {
      throw new Error('the editor did not open: the extension host did not answer');
    }
  } catch (error) {
    // The extension host may still be opening it: it must not stay behind.
    closeCustomEditor(handle);
    throw error;
  }
  const row = webviews.get(handle);
  if (row) {
    row.extensionId = editorProviders.get(viewType)?.extensionId;
  }
  return handle;
}

export function closeCustomEditor(handle: string): void {
  invokeMainThread('closeCustomEditor', {handle}).catch(() => {});
  handleWebviewEvent({type: 'webviewPanelDispose', handle});
}

/** The extension's commands and status entries follow the editor that has the focus. */
export function reportCustomEditorState(handle: string, active: boolean): void {
  invokeMainThread('webviewPanelViewStates', {states: {[handle]: {active, visible: true}}}).catch(() => {});
}

export function postToExtWebview(handle: string, message: unknown): Promise<unknown> {
  const row = webviews.get(handle);
  const extensionId = row?.extensionId ?? (row && providers.get(row.viewType)?.extensionId);
  if (extensionId) {
    userActed(extensionId);
  }
  if (inFront && handle === onScreen && touched.has(handle)) {
    emitActivity(handle, 'acted');
  }
  return invokeMainThread('postMessageToWebview', {handle, message});
}

let onScreen: string | null = null;
/** False while BRcode is not the app in use: every page is then reported hidden and nothing counts as seen. */
let inFront = true;
let shownPanel: string | null = null;
const shownViews = new Set<string>();

function markSeen(row: ExtWebviewDTO): void {
  row.signal = {...row.signal, seenIcon: row.signal?.icon, seenBadge: row.signal?.badge};
}

/** The page the user looks at: what its icon and badge said until now is no longer news. */
export function setWebviewOnScreen(handle: string | null): void {
  onScreen = handle;
  const row = handle === null ? undefined : webviews.get(handle);
  if (inFront && row?.signal) {
    markSeen(row);
    notify();
  }
}

function sendPanelStates(): void {
  const shown = inFront ? shownPanel : null;
  const states = Object.fromEntries(listWebviewPanels().map(p => [p.handle, {active: p.handle === shown, visible: p.handle === shown}]));
  if (Object.keys(states).length) {
    invokeMainThread('webviewPanelViewStates', {states}).catch(() => {});
  }
}

/** Tells the extensions which of their panels is on screen, as VS Code does on every tab switch. */
export function reportPanelStates(shown: string | null): void {
  shownPanel = shown;
  sendPanelStates();
}

function sendViewVisible(handle: string, visible: boolean): void {
  invokeMainThread('webviewViewVisibility', {handle, visible}).catch(() => {});
}

export function reportViewVisible(handle: string, visible: boolean): void {
  if (visible) {
    shownViews.add(handle);
  } else {
    shownViews.delete(handle);
  }
  sendViewVisible(handle, visible && inFront);
}

/** BRcode left the screen, or returned: pages are told, and none is reloaded or closed. */
export function setPagesInFront(front: boolean): void {
  if (front === inFront) {
    return;
  }
  inFront = front;
  sendPanelStates();
  shownViews.forEach(handle => sendViewVisible(handle, front));
  if (front) {
    setWebviewOnScreen(onScreen);
  }
}

/** The user closed a panel tab: tell the extension, then drop it here even if the host is gone. */
export function disposeExtWebviewPanel(handle: string): void {
  invokeMainThread('disposeWebviewPanel', {handle}).catch(() => {});
  handleWebviewEvent({type: 'webviewPanelDispose', handle});
}

export function disposeWebviewView(handle: string): void {
  // ponytail: the extension is not told ($disposeWebviewView is not routed yet).
  webviews.delete(handle);
  messageListeners.delete(handle);
  queued.delete(handle);
  shownViews.delete(handle);
  touched.delete(handle);
  notify();
}

export function resetExtWebviews(): void {
  providers.clear();
  editorProviders.clear();
  webviews.clear();
  messageListeners.clear();
  queued.clear();
  shownViews.clear();
  touched.clear();
  shownPanel = null;
  seq = 0;
  notify();
}
