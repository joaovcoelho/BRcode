/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export type WebviewDTO = {
  id: string;
  title: string;
  html: string;
};

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i;
// asWebviewUri resources (U12): BrcodeWebViewClient serves them from the extension's folder only.
const RESOURCE = /^https:\/\/[a-z0-9+%.-]+\.vscode-resource\.vscode-cdn\.net\//i;

const webviews = new Map<string, WebviewDTO>();
const inbox = new Map<string, unknown[]>();
let seq = 0;
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeWebviews(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function rewriteWebviewHtml(html: string): string {
  return html.replace(/\b(src|href)\s*=\s*(["'])(https?:\/\/[^"']+)\2/gi, (full, attr, quote, url) => {
    if (LOCAL.test(url) || RESOURCE.test(url)) {
      return full;
    }
    return `${attr}=${quote}about:blank${quote}`;
  });
}

export function createWebview(title: string, html: string): WebviewDTO {
  const dto: WebviewDTO = {
    id: `wv${++seq}`,
    title,
    html: rewriteWebviewHtml(html),
  };
  webviews.set(dto.id, dto);
  inbox.set(dto.id, []);
  notify();
  return {...dto};
}

export function getWebview(id: string): WebviewDTO | undefined {
  const dto = webviews.get(id);
  return dto ? {...dto} : undefined;
}

export function listWebviews(): WebviewDTO[] {
  return [...webviews.values()].map(row => ({...row}));
}

export function disposeWebview(id: string): void {
  webviews.delete(id);
  inbox.delete(id);
  notify();
}

export function postMessage(id: string, payload: unknown): unknown {
  const dto = webviews.get(id);
  if (!dto) {
    return undefined;
  }
  const queue = inbox.get(id) ?? [];
  queue.push(payload);
  inbox.set(id, queue);
  return payload;
}

export function takeMessages(id: string): unknown[] {
  const queue = inbox.get(id) ?? [];
  inbox.set(id, []);
  return queue;
}

export function customEditorHtml(uri: string): string {
  return rewriteWebviewHtml(
    `<!doctype html><html><body data-uri="${escapeAttr(uri)}">custom editor</body></html>`,
  );
}

export function matchesCustomEditor(
  fileName: string,
  patterns: string[],
): boolean {
  return patterns.some(pattern => globMatch(fileName, pattern));
}

function globMatch(name: string, pattern: string): boolean {
  if (pattern === '*' || pattern === '*.*') {
    return true;
  }
  if (pattern.startsWith('*.')) {
    return name.toLowerCase().endsWith(pattern.slice(1).toLowerCase());
  }
  return name === pattern;
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

export function registerWebviews(): void {
  webviews.clear();
  inbox.clear();
  seq = 0;
}
