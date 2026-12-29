/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {languageOf} from '../languageOf';

export type TabKind = 'file' | 'untitled' | 'other';
export type CloseMode = 'others' | 'right';
type TabRef = {uri: string; name: string};

export const isMarkdown = (name: string): boolean => languageOf(name) === 'markdown';
export const isHtml = (name: string): boolean => languageOf(name) === 'html';
/** A picture that is text too: it opens as a picture, and its button shows the source. */
export const isSvg = (name: string): boolean => /\.svg$/i.test(name);
/** Files with a text and a page. */
export const hasPreview = (name: string): boolean => isMarkdown(name) || isHtml(name) || isSvg(name);

export const tabKind = (uri: string): TabKind => (uri.startsWith('untitled:') ? 'untitled' : 'file');

const CLOSE_SET = ['Close', 'Close Others', 'Close to the Right', 'Keep Open'];

/**
 * Menu rows per tab kind. Diff, panel and view tabs only close; an untitled file has no path to copy or reveal.
 * `browser` adds Open in External Browser, for HTML files. `code` (landscape code mode, where the editor can split) adds Split Editor to file tabs; `preview` is the row of a tab that has a page.
 */
export function tabMenuItems(kind: TabKind, code = false, preview?: 'Open Preview' | 'Open Source File', browser = false): string[] {
  if (kind === 'other') {
    return ['Close'];
  }
  const rows = [...CLOSE_SET, ...(code ? ['Split Editor'] : []), ...(preview ? [preview] : []), ...(browser ? ['Open in External Browser'] : [])];
  return kind === 'untitled' ? rows : [...rows, 'Copy Path', 'Reveal in Explorer'];
}

/** Uris a Close Others / Close to the Right closes: Keep Open tabs stay. */
export function tabsToClose(tabs: TabRef[], pinned: Record<string, true>, uri: string, mode: CloseMode): string[] {
  const at = tabs.findIndex(t => t.uri === uri);
  if (at < 0) {
    return [];
  }
  return tabs.filter((t, i) => (mode === 'others' ? i !== at : i > at) && !pinned[t.uri]).map(t => t.uri);
}

export function dirtyNamesAmong(tabs: TabRef[], uris: string[], isDirty: (uri: string) => boolean): string[] {
  return tabs.filter(t => uris.includes(t.uri) && isDirty(t.uri)).map(t => t.name);
}

export const discardMessage = (names: string[]): string => `Unsaved edits in ${names.join(', ')} will be lost.`;
