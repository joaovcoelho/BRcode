/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Comparisons that extensions open with vscode.diff, such as a change an agent proposes. The sidecar reads both
// texts (src/sidecar/editors.ts); the app shows them. Closing one tells the extension, which may take it as a refusal.

import {create} from 'zustand';
import {executeCommand} from './commands';
import {refuseUserSettings} from './configuration';
import {sendEditorEvent} from './extHost';

export type ExtDiff = {id: string; title: string; uri: string; original: string; modified: string};

export const SHOW_DIFF_COMMAND_ID = 'brcode.showDiff';
export const DIFF_FAILED_COMMAND_ID = 'brcode.diffFailed';

export const useExtDiffs = create<{diffs: ExtDiff[]}>(() => ({diffs: []}));

const without = (id: string) => useExtDiffs.getState().diffs.filter(d => d.id !== id);

export async function showDiffRequest(args: unknown): Promise<boolean> {
  const {id, title, uri, originalUri, original, modified} = (args ?? {}) as Record<string, unknown>;
  if (![id, title, uri, originalUri, original, modified].every(value => typeof value === 'string')) {
    throw new Error('showDiff: bad request');
  }
  refuseUserSettings(uri as string);
  refuseUserSettings(originalUri as string);
  const diff = {id, title, uri, original, modified} as ExtDiff;
  const {diffs} = useExtDiffs.getState();
  useExtDiffs.setState({diffs: diffs.some(d => d.id === id) ? diffs.map(d => (d.id === id ? diff : d)) : [...diffs, diff]});
  await executeCommand(SHOW_DIFF_COMMAND_ID, [diff.id]);
  return true;
}

export async function diffFailedRequest(): Promise<void> {
  await executeCommand(DIFF_FAILED_COMMAND_ID);
}

/** The extension closed it: it knows already. */
export function closeDiffRequest(args: unknown): boolean {
  useExtDiffs.setState({diffs: without(String((args as {id?: unknown} | null)?.id))});
  return true;
}

/** The user closed its tab. */
export function closeExtDiff(id: string): void {
  useExtDiffs.setState({diffs: without(id)});
  sendEditorEvent({type: 'diffClosed', id});
}

/** The extension host they belong to is gone. */
export function resetExtDiffs(): void {
  if (useExtDiffs.getState().diffs.length) {
    useExtDiffs.setState({diffs: []});
  }
}
