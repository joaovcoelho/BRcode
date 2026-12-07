/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// App side of the workbench commands the sidecar forwards (src/sidecar/workbenchCommands.ts).

import {openExternal} from './app';
import {executeCommand, setContext, type Json} from './commands';
import {refuseUserSettings} from './configuration';
import {RESTART_EXT_HOST_COMMAND_ID} from './extHost';

export const OPEN_FILE_COMMAND_ID = 'brcode.openFile';
export const SHOW_EXTENSION_VIEWS_COMMAND_ID = 'brcode.showExtensionViews';
export const SHOW_PALETTE_COMMAND_ID = 'brcode.showPalette';

const VIEW_COMMAND = /^workbench\.view\.extension\.|\.focus$/;

/** Opens a file or http(s) link; `columnAndOptions` is the `[column, options]` pair the extension host sends. */
async function openUri(uri: unknown, columnAndOptions: unknown): Promise<void> {
  const text = String(uri);
  if (/^https?:/i.test(text)) {
    await openExternal(text);
  } else if (/^file:/i.test(text)) {
    refuseUserSettings(text);
    const line = Number((columnAndOptions as Array<{selection?: {startLineNumber?: number}} | undefined> | undefined)?.[1]?.selection?.startLineNumber);
    await executeCommand(OPEN_FILE_COMMAND_ID, [text, line > 0 ? line : 0]);
  }
}

export async function workbenchCommand(request: unknown): Promise<void> {
  const {id, args = []} = request as {id: string; args?: unknown[]};
  if (typeof id !== 'string' || !Array.isArray(args)) {
    throw new Error('workbenchCommand: bad request');
  }
  if (id === '_workbench.open' || id === 'vscode.open') {
    await openUri(args[0], args[1]);
  } else if (id === '_workbench.openWith') {
    // shortcut: the app has one editor; every viewId opens the default one, upgrade when custom editors need a choice.
    await openUri(args[0], args[2]);
  } else if (id === '_workbench.diff') {
    // shortcut: the app diffs only source control changes; opens the right side.
    await openUri(args[1], args[3]);
  } else if (id === 'workbench.action.openSettings') {
    await executeCommand(id);
  } else if (id === 'workbench.action.reloadWindow') {
    // Not awaited: the restart ends the sidecar that is waiting for this answer.
    void executeCommand(RESTART_EXT_HOST_COMMAND_ID);
  } else if (id === 'workbench.action.showCommands') {
    await executeCommand(SHOW_PALETTE_COMMAND_ID);
  } else if (VIEW_COMMAND.test(id)) {
    await executeCommand(SHOW_EXTENSION_VIEWS_COMMAND_ID);
  } else {
    throw new Error(`workbenchCommand: unknown command ${id}`);
  }
}

export function setContextRequest(request: unknown): void {
  const {key, value} = request as {key: string; value: Json};
  if (typeof key !== 'string') {
    throw new Error('setContext: bad key');
  }
  setContext(key, value ?? null);
}
