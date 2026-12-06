/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// State of extension tree views fed by the sidecar treeView* events (src/sidecar/treeViews.ts).
// The UI reads it and loads rows lazily through treeChildren.

import {invokeMainThread} from './extHost';

export type TreeItemDTO = {handle: string; label: string; description?: string; collapsible: boolean; themeIcon?: string; hasCommand: boolean};
export type TreeViewDTO = {viewId: string; title?: string; description?: string; message?: string; badge?: number; refreshes: number};

const trees = new Map<string, TreeViewDTO>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function handleTreeViewEvent(event: {type: string; [key: string]: unknown}): void {
  const viewId = String(event.viewId);
  if (event.type === 'treeViewProvider') {
    trees.set(viewId, {viewId, refreshes: 0});
    notify();
    return;
  }
  const row = trees.get(viewId);
  if (!row) {
    return;
  }
  switch (event.type) {
    case 'treeViewRefresh':
      row.refreshes += 1;
      break;
    case 'treeViewMessage':
      row.message = typeof event.message === 'string' ? event.message : undefined;
      break;
    case 'treeViewTitle':
      row.title = typeof event.title === 'string' ? event.title : undefined;
      row.description = typeof event.description === 'string' ? event.description : undefined;
      break;
    case 'treeViewBadge':
      row.badge = typeof event.badge === 'number' ? event.badge : undefined;
      break;
    case 'treeViewDisposed':
      trees.delete(viewId);
      break;
    default:
      return;
  }
  notify();
}

export function listTreeViews(): string[] {
  return [...trees.keys()];
}

export function getTreeView(viewId: string): TreeViewDTO | undefined {
  const row = trees.get(viewId);
  return row ? {...row} : undefined;
}

export function subscribeTreeViews(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Rows under `handle`, or the roots; empty while the host is not ready. */
export async function loadTreeChildren(viewId: string, handle?: string): Promise<TreeItemDTO[]> {
  const rows = await invokeMainThread('treeChildren', {viewId, handle});
  return Array.isArray(rows) ? (rows as TreeItemDTO[]) : [];
}

export function clickTreeItem(viewId: string, handle: string): Promise<unknown> {
  return invokeMainThread('treeItemClick', {viewId, handle});
}

export function setTreeVisible(viewId: string, visible: boolean): void {
  invokeMainThread('treeSetVisible', {viewId, visible}).catch(() => {});
}

export function resetTreeViews(): void {
  trees.clear();
  notify();
}
