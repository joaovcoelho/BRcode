/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export const TAB_LABEL_MAX = 20;
const ELLIPSIS = '…';

/** Cuts the middle of a long name so the end, and the extension with it, stays readable. */
export function middleEllipsis(text: string, max = TAB_LABEL_MAX): string {
  if (text.length <= max) {
    return text;
  }
  const dot = text.lastIndexOf('.');
  const ext = dot > 0 ? text.slice(dot) : '';
  const tail = ext && ext.length <= max / 2 ? ext.length + 2 : Math.floor((max - 1) / 2);
  return text.slice(0, max - 1 - tail) + ELLIPSIS + text.slice(text.length - tail);
}

/** Name of the folder that holds the file, for any uri scheme the explorer uses (file, SAF, content). */
export function parentFolderName(uri: string): string {
  let path = uri;
  try {
    path = decodeURIComponent(uri);
  } catch {
    // a malformed escape keeps the raw uri
  }
  const parent = path.split('/').filter(Boolean).slice(-2, -1)[0] ?? '';
  return parent.replace(/^[A-Za-z]+:/, '');
}

/** Label per tab uri: the name, plus the parent folder when another open tab has the same name. */
export function tabLabels(tabs: Array<{uri: string; name: string}>): Record<string, string> {
  const count = new Map<string, number>();
  tabs.forEach(t => count.set(t.name, (count.get(t.name) ?? 0) + 1));
  return Object.fromEntries(
    tabs.map(t => {
      const parent = (count.get(t.name) ?? 0) > 1 ? parentFolderName(t.uri) : '';
      return [t.uri, middleEllipsis(parent ? `${parent}/${t.name}` : t.name)];
    }),
  );
}
