/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// U10: MainThreadWebviews, MainThreadWebviewViews and MainThreadWebviewPanels between the vendor
// extension host (RPCProtocol) and Hermes (NDJSON). The sidecar holds no webview DOM: it relays
// state and messages, the UI renders them.
//
// Sidecar -> Hermes events (handle is the vendor WebviewHandle string):
//   {type:'webviewViewProvider', viewType, extensionId, retainContextWhenHidden}
//   {type:'webviewViewProviderRemoved', viewType}
//   {type:'webviewViewTitle', handle, title?}  {type:'webviewViewDescription', handle, description?}
//   {type:'webviewViewShow', handle, preserveFocus}
//   {type:'webviewHtml', handle, html}  {type:'webviewOptions', handle, options}
//   {type:'webviewMessage', handle, message}    message is the JSON text the extension posted
//   {type:'webviewPanelCreate', handle, viewType, extensionId, title, options, panelOptions, showOptions}
//   {type:'webviewPanelTitle'|'webviewPanelReveal'|'webviewPanelDispose', handle, ...}
// Hermes -> sidecar, as {type:'rpc', id, name, args}:
//   resolveWebviewView    {viewType, handle, title?, state?}  Hermes picks the handle for a view
//   postMessageToWebview  {handle, message}                   message is any JSON value
//   disposeWebviewPanel   {handle}                            the user closed the panel tab
//   webviewPanelViewStates {states}                          handle -> {active, visible} of every open panel
//   webviewViewVisibility {handle, visible}                   a view tab was shown or hidden

import {CancellationToken} from '../../vendor/vscode/src/vs/base/common/cancellation.js';
import {ExtHostContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import {SerializableObjectWithBuffers} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/proxyIdentifier.js';
import type {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';
import type {MainThreadHandlers} from './protocol';
import {extractBytes, inlineBytes, pageBytes} from './webviewBytes';

type Json = Record<string, unknown>;

const idOf = (ext: {id?: unknown} | undefined): string => {
  const id = ext?.id as {value?: unknown} | string | undefined;
  return typeof id === 'object' && id !== null ? String(id.value) : String(id);
};

// shortcut: panels are not restored after a restart; call ExtHostWebviewPanels.$deserializeWebviewPanel on start when restore lands.

export function webviewHandlers(emit: (msg: Json) => void): MainThreadHandlers {
  return {
    'MainThreadWebviews.$setHtml': (handle: string, html: string) => {
      pageBytes.html(handle, html);
      emit({type: 'webviewHtml', handle, html});
    },
    'MainThreadWebviews.$setOptions': (handle: string, options: unknown) => emit({type: 'webviewOptions', handle, options}),
    'MainThreadWebviews.$postMessage': (handle, message, ...buffers) => {
      emit({type: 'webviewMessage', handle, message: inlineBytes(message, buffers, bytes => pageBytes.put(handle, bytes))});
      return true;
    },
    'MainThreadWebviewViews.$registerWebviewViewProvider': (
      ext: {id?: unknown},
      viewType: string,
      options?: {retainContextWhenHidden?: boolean},
    ) => emit({type: 'webviewViewProvider', viewType, extensionId: idOf(ext), retainContextWhenHidden: !!options?.retainContextWhenHidden}),
    'MainThreadWebviewViews.$unregisterWebviewViewProvider': (viewType: string) => emit({type: 'webviewViewProviderRemoved', viewType}),
    'MainThreadWebviewViews.$setWebviewViewTitle': (handle: string, title?: string) => emit({type: 'webviewViewTitle', handle, title}),
    'MainThreadWebviewViews.$setWebviewViewDescription': (handle: string, description?: string) =>
      emit({type: 'webviewViewDescription', handle, description}),
    'MainThreadWebviewViews.$show': (handle: string, preserveFocus: boolean) => emit({type: 'webviewViewShow', handle, preserveFocus}),
    'MainThreadWebviewViews.$setWebviewViewBadge': (handle, badge) => emit({type: 'webviewBadge', handle, badge: badge?.value}),
    'MainThreadWebviewPanels.$setIconPath': (handle, icon) => emit({type: 'webviewIcon', handle, icon: icon && ('id' in icon ? icon.id : icon.dark.path)}),
    'MainThreadWebviewPanels.$createWebviewPanel': (
      ext: {id?: unknown},
      handle: string,
      viewType: string,
      init: {title?: string; webviewOptions?: unknown; panelOptions?: unknown},
      showOptions: unknown,
    ) =>
      emit({
        type: 'webviewPanelCreate',
        handle,
        viewType,
        extensionId: idOf(ext),
        title: init?.title,
        options: init?.webviewOptions,
        panelOptions: init?.panelOptions,
        showOptions,
      }),
    // shortcut: no panel state is restored across restarts, so serializers are not tracked; keep a set when restore lands.
    'MainThreadWebviewPanels.$registerSerializer': () => {},
    'MainThreadWebviewPanels.$unregisterSerializer': () => {},
    'MainThreadWebviewPanels.$disposeWebview': (handle: string) => {
      pageBytes.drop(handle);
      emit({type: 'webviewPanelDispose', handle});
    },
    'MainThreadWebviewPanels.$reveal': (handle: string, showOptions: unknown) => emit({type: 'webviewPanelReveal', handle, showOptions}),
    'MainThreadWebviewPanels.$setTitle': (handle: string, title: string) => emit({type: 'webviewPanelTitle', handle, title}),
  };
}

const REQUESTS = new Set(['resolveWebviewView', 'postMessageToWebview', 'disposeWebviewPanel', 'webviewPanelViewStates', 'webviewViewVisibility']);

export function isWebviewRequest(name: string): boolean {
  return REQUESTS.has(name);
}

type Request = {viewType?: unknown; handle?: unknown; title?: unknown; state?: unknown; message?: unknown; visible?: unknown; states?: unknown};

/** Answers a Hermes webview call; throws on bad args, so the caller reports an rpcError. */
export async function webviewRequest(rpc: RPCProtocol, name: string, args: Request): Promise<null> {
  if (name === 'webviewPanelViewStates') {
    const states = Object.entries((args?.states ?? {}) as Record<string, {active: boolean; visible: boolean}>);
    rpc
      .getProxy(ExtHostContext.ExtHostWebviewPanels)
      .$onDidChangeWebviewPanelViewStates(Object.fromEntries(states.map(([handle, s]) => [handle, {active: !!s.active, visible: !!s.visible, position: 0}])));
    return null;
  }
  if (typeof args?.handle !== 'string') {
    throw new Error(`${name}: handle missing`);
  }
  if (name === 'disposeWebviewPanel') {
    pageBytes.drop(args.handle);
    await rpc.getProxy(ExtHostContext.ExtHostWebviewPanels).$onDidDisposeWebviewPanel(args.handle);
    return null;
  }
  if (name === 'webviewViewVisibility') {
    rpc.getProxy(ExtHostContext.ExtHostWebviewViews).$onDidChangeWebviewViewVisibility(args.handle, args.visible === true);
    return null;
  }
  if (name === 'postMessageToWebview') {
    const {message, buffers} = extractBytes(args.message);
    await rpc.getProxy(ExtHostContext.ExtHostWebviews).$onMessage(args.handle, message, new SerializableObjectWithBuffers(buffers));
    return null;
  }
  if (typeof args.viewType !== 'string') {
    throw new Error('resolveWebviewView: viewType missing');
  }
  // The workbench fires this before it resolves a view; a lazy extension registers its provider then.
  await rpc.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(`onView:${args.viewType}`, 0 /* ActivationKind.Normal */);
  await rpc
    .getProxy(ExtHostContext.ExtHostWebviewViews)
    .$resolveWebviewView(args.handle, args.viewType, typeof args.title === 'string' ? args.title : undefined, args.state, CancellationToken.None);
  return null;
}
