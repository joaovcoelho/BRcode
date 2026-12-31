/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// VS Code registers its workbench commands in browser files the sidecar cannot load. Since the
// vendor CommandService rejects unknown ids, extensions that call them would fail. Each id is
// registered here: forwarded to the app, or a no-op. The vendor CommandsRegistry is injected so
// this file stays free of vendor imports.

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
type Disposable = {dispose(): void};
type Handler = (accessor: unknown, ...args: unknown[]) => unknown;
export type CommandRegistry = {registerCommand(id: string, handler: Handler): Disposable};
type Json = Record<string, any>;

const ASK_TIMEOUT_MS = 10_000;

// The app maps these in src/host/workbench.ts.
const FORWARDED = [
  '_workbench.open',
  'vscode.open',
  '_workbench.openWith',
  'workbench.action.openSettings',
  'workbench.action.reloadWindow',
  'workbench.action.showCommands',
];

// shortcut: the app has no such action; resolves undefined like a missing editor feature. Map when it has one.
const NO_OP = [
  'revealInExplorer',
  'revealFileInOS',
  'workbench.action.openGlobalKeybindings',
  'workbench.action.moveEditorToNewWindow',
  'workbench.action.lockEditorGroup',
  'workbench.action.pinEditor',
  'workbench.action.focusFirstEditorGroup',
  // The PDF preview asks for this before it moves to its page field; the app's web view keeps the focus itself.
  'workbench.action.focusActiveEditorGroup',
  'workbench.action.openEditorAtIndex',
  'workbench.action.reopenClosedEditor',
  'workbench.action.files.saveAs',
  'workbench.action.openWalkthrough',
  'workbench.action.terminal.clearSelection',
  'workbench.action.terminal.copySelection',
  'workbench.action.terminal.selectAll',
  'notebook.cell.execute',
  'default:type',
  '_workbench.changes',
  '_files.windowOpen',
];

/** Ids VS Code generates for an extension's views and view containers (viewsExtensionPoint.ts). */
export function viewCommandIds(extension: Json): string[] {
  const contributes = extension.contributes ?? {};
  const containers = Object.values(contributes.viewsContainers ?? {}).flat() as Json[];
  const views = Object.values(contributes.views ?? {}).flat() as Json[];
  return [
    ...containers.map(c => `workbench.view.extension.${c.id}`),
    ...views.map(v => `${v.id}.focus`),
  ];
}

export function workbenchCommands(registry: CommandRegistry, ask: Ask, stringifyUris: (value: unknown) => unknown, languageHandlers: Record<string, (...args: any[]) => unknown> = {}) {
  const forward = (id: string): Handler => (_accessor, ...args) =>
    ask('workbenchCommand', {id, args: stringifyUris(args)}, ASK_TIMEOUT_MS).then(() => undefined);
  for (const id of FORWARDED) {
    registry.registerCommand(id, forward(id));
  }
  for (const id of NO_OP) {
    registry.registerCommand(id, () => undefined);
  }
  for (const [id, handler] of Object.entries(languageHandlers)) {
    registry.registerCommand(id, (_accessor, ...args) => handler(...args));
  }
  // Mirrors vendor contextKeyService.ts setContext; that file needs a window.
  registry.registerCommand('_setContext', (_accessor, key, value) =>
    ask('setContext', {key: String(key), value: stringifyUris(value)}, ASK_TIMEOUT_MS).then(() => undefined));

  const byExtension = new Map<string, Disposable[]>();
  const remove = (extensionId: string) => {
    byExtension.get(extensionId)?.forEach(d => d.dispose());
    byExtension.delete(extensionId);
  };
  return {
    add(extensionId: string, extension: Json) {
      remove(extensionId);
      byExtension.set(extensionId, viewCommandIds(extension).map(id => registry.registerCommand(id, forward(id))));
    },
    remove,
  };
}
