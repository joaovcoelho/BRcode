/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadTreeViews between the vendor extension host (RPCProtocol) and Hermes (NDJSON).
// The sidecar keeps only the command of each item; the UI gets plain rows and asks for children lazily.
//
// Sidecar -> Hermes events:
//   {type:'treeViewProvider', viewId}  {type:'treeViewRefresh', viewId}  {type:'treeViewDisposed', viewId}
//   {type:'treeViewMessage', viewId, message?}  {type:'treeViewTitle', viewId, title, description?}
//   {type:'treeViewBadge', viewId, badge?}
// Hermes -> sidecar, as {type:'rpc', id, name, args}:
//   treeChildren     {viewId, handle?}   answers TreeItemDTO[] (root when handle is absent)
//   treeItemClick    {viewId, handle}    runs the item's command
//   treeSetVisible   {viewId, visible}

import {ExtHostContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import type {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';
import type {MainThreadHandlers} from './protocol';

type Json = Record<string, unknown>;
type Command = {id: string; arguments?: unknown[]};
type Text = string | {value?: unknown} | undefined;

export type TreeItemDTO = {handle: string; label: string; description?: string; collapsible: boolean; themeIcon?: string; hasCommand: boolean};

const textOf = (t: Text): string | undefined => (typeof t === 'object' ? (typeof t.value === 'string' ? t.value : undefined) : t);

// viewId -> handle -> command; replaced on refresh because the app reloads the whole tree.
const commands = new Map<string, Map<string, Command>>();

export function treeViewHandlers(emit: (msg: Json) => void): MainThreadHandlers {
  return {
    'MainThreadTreeViews.$registerTreeViewDataProvider': async (viewId: string) => {
      commands.set(viewId, new Map());
      emit({type: 'treeViewProvider', viewId});
    },
    // shortcut: the UI reloads the whole tree on any refresh; honour itemsToRefresh when partial reload matters.
    'MainThreadTreeViews.$refresh': async (viewId: string) => {
      commands.get(viewId)?.clear();
      emit({type: 'treeViewRefresh', viewId});
    },
    'MainThreadTreeViews.$setMessage': (viewId: string, message: Text) => emit({type: 'treeViewMessage', viewId, message: textOf(message)}),
    'MainThreadTreeViews.$setTitle': (viewId: string, title: string, description?: string) =>
      emit({type: 'treeViewTitle', viewId, title, description}),
    'MainThreadTreeViews.$setBadge': (viewId: string, badge?: {value?: number}) => emit({type: 'treeViewBadge', viewId, badge: badge?.value}),
    'MainThreadTreeViews.$disposeTree': async (viewId: string) => {
      commands.delete(viewId);
      emit({type: 'treeViewDisposed', viewId});
    },
    // shortcut: reveal does not scroll or expand the UI tree; add it with a controlled tree component.
    'MainThreadTreeViews.$reveal': async () => {},
  };
}

const REQUESTS = new Set(['treeChildren', 'treeItemClick', 'treeSetVisible']);

export function isTreeViewRequest(name: string): boolean {
  return REQUESTS.has(name);
}

type Request = {viewId?: unknown; handle?: unknown; visible?: unknown};

/** Answers a Hermes tree call; throws on bad args, so the caller reports an rpcError. */
export async function treeViewRequest(rpc: RPCProtocol, name: string, args: Request): Promise<TreeItemDTO[] | null> {
  const {viewId, handle} = args ?? {};
  if (typeof viewId !== 'string') {
    throw new Error(`${name}: viewId missing`);
  }
  const trees = rpc.getProxy(ExtHostContext.ExtHostTreeViews);
  if (name === 'treeSetVisible') {
    trees.$setVisible(viewId, args.visible === true);
    return null;
  }
  if (name === 'treeItemClick') {
    const command = typeof handle === 'string' ? commands.get(viewId)?.get(handle) : undefined;
    if (command) {
      await rpc.getProxy(ExtHostContext.ExtHostCommands).$executeContributedCommand(command.id, ...(command.arguments ?? []));
    }
    return null;
  }
  if (handle === undefined) {
    // A lazy extension creates its tree on onView:<id>.
    await rpc.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(`onView:${viewId}`, 0 /* ActivationKind.Normal */);
  }
  const reply = await trees.$getChildren(viewId, typeof handle === 'string' ? [handle] : undefined);
  // A group is [index, ...children], or {index, message} when the provider threw.
  const group = reply?.[0];
  if (group && 'index' in group) {
    throw new Error(group.message);
  }
  const items = (group?.slice(1) ?? []).filter(item => typeof item === 'object');
  const byHandle = commands.get(viewId) ?? new Map<string, Command>();
  commands.set(viewId, byHandle);
  return items.map(item => {
    if (item.command) {
      byHandle.set(item.handle, item.command);
    }
    const description = typeof item.description === 'string' ? item.description : undefined;
    return {
      handle: item.handle,
      label: textOf(item.label?.label) ?? item.resourceUri?.path?.split('/').pop() ?? '',
      description,
      collapsible: (item.collapsibleState ?? 0) > 0,
      themeIcon: item.themeIcon?.id,
      hasCommand: !!item.command,
    };
  });
}
