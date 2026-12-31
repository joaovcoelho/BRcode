/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadCustomEditors for read-only custom editors: what VS Code's mainThreadCustomEditors.ts does to open and
// close one, without its editor inputs, saving or diffs. The page itself goes through webviews.ts.
//
// Sidecar -> Hermes: {type:'webviewCustomEditorProvider', viewType, extensionId, location}
// Hermes -> sidecar: openCustomEditor {viewType, handle, path, title}, closeCustomEditor {handle}
//
// shortcut: a text editor provider ($registerTextEditorProvider) stays unhandled; add it when an extension's text editor must open.

import {CancellationToken} from '../../vendor/vscode/src/vs/base/common/cancellation.js';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {ExtHostContext} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import type {RPCProtocol} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/rpcProtocol.js';
import type {MainThreadHandlers} from './protocol';
import {pageBytes} from './webviewBytes';

type Json = Record<string, unknown>;
type Editor = {key: string; opened: Promise<unknown>};
type Document = {uses: number; created: Promise<unknown>};

export function customEditors(emit: (msg: Json) => void) {
  const providers = new Map<string, unknown>();
  const documents = new Map<string, Document>();
  const disposing = new Map<string, Promise<unknown>>();
  const editors = new Map<string, Editor>();
  // Handles whose extension is still starting; a close takes one out, and then nothing is made for it.
  const starting = new Set<string>();

  const handlers: MainThreadHandlers = {
    'MainThreadCustomEditors.$registerCustomEditorProvider': (
      ext: {id?: {value?: string}; location?: unknown},
      viewType: string,
      options: unknown,
    ) => {
      providers.set(viewType, options);
      emit({type: 'webviewCustomEditorProvider', viewType, extensionId: ext.id?.value, location: URI.revive(ext.location as URI).fsPath});
    },
    'MainThreadCustomEditors.$unregisterEditorProvider': (viewType: string) => void providers.delete(viewType),
    // The app has no outline for a custom editor.
    'MainThreadCustomEditors.$onDidChangeCustomEditorOutline': () => {},
  };

  async function open(rpc: RPCProtocol, {viewType, handle, path, title}: {viewType: string; handle: string; path: string; title: string}) {
    starting.add(handle);
    await rpc.getProxy(ExtHostContext.ExtHostExtensionService).$activateByEvent(`onCustomEditor:${viewType}`, 0 /* ActivationKind.Normal */);
    if (!starting.delete(handle)) {
      return;
    }
    if (!providers.has(viewType)) {
      throw new Error(`no editor for ${viewType}: its extension did not start`);
    }
    const proxy = rpc.getProxy(ExtHostContext.ExtHostCustomEditors);
    const resource = URI.file(path);
    const key = `${viewType} ${path}`;
    let document = documents.get(key);
    if (!document) {
      const create = () => proxy.$createCustomDocument(resource, viewType, undefined, undefined, CancellationToken.None);
      document = {uses: 0, created: (disposing.get(key) ?? Promise.resolve()).then(create)};
      documents.set(key, document);
    }
    document.uses++;
    const opened = document.created.then(() =>
      proxy.$resolveCustomEditor(
        resource,
        handle,
        viewType,
        {title, contentOptions: {}, options: providers.get(viewType) as never, active: true},
        0,
        CancellationToken.None,
      ),
    );
    editors.set(handle, {key, opened});
    try {
      await opened;
    } catch (error) {
      await close(rpc, handle);
      throw error;
    }
  }

  async function close(rpc: RPCProtocol, handle: string): Promise<void> {
    starting.delete(handle);
    pageBytes.drop(handle);
    const editor = editors.get(handle);
    if (!editor) {
      return;
    }
    editors.delete(handle);
    await editor.opened.catch(() => {});
    await rpc.getProxy(ExtHostContext.ExtHostWebviewPanels).$onDidDisposeWebviewPanel(handle);
    const document = documents.get(editor.key);
    if (!document || --document.uses > 0) {
      return;
    }
    documents.delete(editor.key);
    const [viewType, ...path] = editor.key.split(' ');
    const gone = document.created
      .then(() => rpc.getProxy(ExtHostContext.ExtHostCustomEditors).$disposeCustomDocument(URI.file(path.join(' ')), viewType))
      .catch(() => {});
    disposing.set(editor.key, gone);
    await gone;
  }

  async function request(rpc: RPCProtocol, name: string, args: Json): Promise<null> {
    if (typeof args?.handle !== 'string') {
      throw new Error(`${name}: handle missing`);
    }
    if (name === 'closeCustomEditor') {
      await close(rpc, args.handle);
    } else if (typeof args.viewType === 'string' && typeof args.path === 'string') {
      await open(rpc, {viewType: args.viewType, handle: args.handle, path: args.path, title: String(args.title ?? '')});
    } else {
      throw new Error(`${name}: viewType or path missing`);
    }
    return null;
  }

  return {handlers, request, isRequest: (name: string) => name === 'openCustomEditor' || name === 'closeCustomEditor'};
}
