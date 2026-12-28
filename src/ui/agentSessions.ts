/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Agent sessions: the open webview panels and views of the AI and Chat extensions. Everything here follows
// what an extension declares or opens; no extension is named.

import {executeCommand} from '../host/commands';
import {disposeExtWebviewPanel, listWebviewPanels, subscribeExtWebviews, type ExtWebviewDTO} from '../host/extWebviews';
import {signalOf, type WebviewSignal} from '../host/webviewSignals';
import {listExtensions, readManifestCommands} from '../host/extensions';
import type {ViewRow} from './WebviewViewsPane';

export type AgentSession = {key: string; kind: 'panel' | 'view'; id: string; title: string; extensionId: string; signal?: WebviewSignal};

const same = (a: string | undefined, b: string) => a?.toLowerCase() === b.toLowerCase();

/** Session keys in the order they were opened, for every list that shows them. */
const opened: string[] = [];

/** Panels and views of `agentIds` in the order they were opened. */
export function agentSessions(agentIds: string[], views: ViewRow[], panels: ExtWebviewDTO[], viewPages: ExtWebviewDTO[] = []): AgentSession[] {
  const signal = (page: ExtWebviewDTO | undefined) => {
    const said = page?.signal && signalOf(page.signal);
    return said ? {signal: said} : {};
  };
  const idOf = (extensionId: string | undefined) => agentIds.find(id => same(extensionId, id));
  const rows: AgentSession[] = [
    ...views.flatMap(v => (idOf(v.extensionId) ? [{key: `view:${v.viewType}`, kind: 'view' as const, id: v.viewType, title: v.title, extensionId: idOf(v.extensionId)!, ...signal(viewPages.find(p => p.viewType === v.viewType))}] : [])),
    ...panels.flatMap(p => (idOf(p.extensionId) ? [{key: `panel:${p.handle}`, kind: 'panel' as const, id: p.handle, title: p.title, extensionId: idOf(p.extensionId)!, ...signal(p)}] : [])),
  ];
  const open = [...views.map(v => `view:${v.viewType}`), ...panels.map(p => `panel:${p.handle}`)];
  const known = opened.filter(key => open.includes(key));
  opened.splice(0, opened.length, ...known, ...open.filter(key => !known.includes(key)));
  rows.sort((a, b) => opened.indexOf(a.key) - opened.indexOf(b.key));
  const seen = new Map<string, number>();
  return rows.map(row => {
    const n = (seen.get(row.title) ?? 0) + 1;
    seen.set(row.title, n);
    return n > 1 ? {...row, title: `${row.title} ${n}`} : row;
  });
}

export const SIGNAL_TEXT: Record<WebviewSignal, string> = {waiting: 'Waiting for you', finished: 'Finished', activity: 'New activity'};
const SIGNAL_ORDER: (WebviewSignal | undefined)[] = ['waiting', 'finished', 'activity', undefined];

/** Those that want the user first; the rest keep the order in which they were opened. */
export const bySignal = (sessions: AgentSession[]): AgentSession[] =>
  [...sessions].sort((a, b) => SIGNAL_ORDER.indexOf(a.signal) - SIGNAL_ORDER.indexOf(b.signal));

export function closeSession(session: AgentSession, closeView: (viewType: string) => void): void {
  if (session.kind === 'panel') {
    disposeExtWebviewPanel(session.id);
  } else {
    closeView(session.id);
  }
}

const OPENS_A_TAB = /\bopen in (?:a )?(?:new )?(?:editor )?tab\b/i;
const NEW_CONVERSATION = /\bnew\b.*\b(chat|session|conversation|thread|task)\b/i;

export type NewSession = {command?: string; opensTab: boolean};

/** How an extension starts a session: a further tab when it has a command for one, else its one view. */
export async function newSessionOf(extensionId: string): Promise<NewSession> {
  const ext = listExtensions().find(e => e.id === extensionId);
  const commands = ext ? await readManifestCommands(ext) : [];
  const tab = commands.find(c => OPENS_A_TAB.test(c.title));
  return tab ? {command: tab.command, opensTab: true} : {command: commands.find(c => NEW_CONVERSATION.test(c.title))?.command, opensTab: false};
}

export const START_TIMEOUT_MS = 10_000;

/** Runs a command that opens a tab; answers the new panel's handle, or null when none came in time. */
export function openSessionTab(extensionId: string, command: string, timeoutMs = START_TIMEOUT_MS): Promise<string | null> {
  const before = new Set(listWebviewPanels().map(p => p.handle));
  return new Promise(resolve => {
    let off = () => {};
    const done = (handle: string | null) => {
      clearTimeout(timer);
      off();
      resolve(handle);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    off = subscribeExtWebviews(() => {
      const fresh = listWebviewPanels().find(p => !before.has(p.handle) && same(p.extensionId, extensionId));
      if (fresh) {
        done(fresh.handle);
      }
    });
    executeCommand(command).catch(() => {});
  });
}
