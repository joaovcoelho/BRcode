/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileEntryDTO} from '../../host/files';
import {copyTree, freeName} from '../explorer';
import {isInside} from './treeDrag';

export type TransferInput = {
  entry: FileEntryDTO;
  dir: string;
  cut: boolean;
  workspaceUri: string | null;
  explorerRoot: string;
  /** Read after the sibling listing, so a file opened meanwhile still counts. */
  selectedUri: () => string | null;
  entries: FileEntryDTO[];
  childrenByUri: Record<string, FileEntryDTO[]>;
};

export type TransferOps = {
  list: (dirUri: string) => Promise<FileEntryDTO[]>;
  mkdir: (dirUri: string, name: string) => Promise<FileEntryDTO>;
  copy: (workspaceUri: string, uri: string, destDirUri: string, name: string) => Promise<FileEntryDTO>;
  remove: (workspaceUri: string, uri: string) => Promise<unknown>;
  cancelAutoSave: () => void;
  onMoved: (from: string, to: {uri: string; name: string}) => void;
  expand: (dirUri: string) => void;
  reload: () => Promise<void>;
  status: (text: string) => void;
  error: (message: string) => void;
};

/** Copies `entry` into `dir` under a free name (" copy" before the extension, like VS Code); `cut` moves it. */
export async function transfer(input: TransferInput, ops: TransferOps): Promise<boolean> {
  const {entry, dir, cut, workspaceUri} = input;
  if (!workspaceUri) {
    return false;
  }
  if (entry.type === 'directory' && isInside(dir, entry.uri)) {
    ops.status(`Cannot put ${entry.name} inside itself`);
    return false;
  }
  let partial: string | null = null;
  try {
    const siblings = dir === input.explorerRoot ? input.entries : (input.childrenByUri[dir] ?? (await ops.list(dir)));
    if (cut && siblings.some((e) => e.uri === entry.uri)) {
      return false;
    }
    const name = freeName(entry.name, new Set(siblings.map((e) => e.name)));
    const selected = input.selectedUri();
    if (cut && selected && isInside(selected, entry.uri)) {
      // An autosave mid-copy would write to the original; the dirty buffer follows the tab instead.
      ops.cancelAutoSave();
    }
    const copied = await copyTree(entry, dir, name, {
      list: ops.list,
      mkdir: async (parent, folder) => {
        const made = await ops.mkdir(parent, folder);
        partial ??= made.uri;
        return made;
      },
      copyFile: (uri, destDir, newName) => ops.copy(workspaceUri, uri, destDir, newName),
    });
    partial = null;
    if (cut) {
      // The copy exists before the original goes, so a failed copy loses nothing.
      await ops.remove(workspaceUri, entry.uri);
      ops.onMoved(entry.uri, {uri: copied.uri, name});
    }
    ops.expand(dir);
    await ops.reload();
    ops.status(`${cut ? 'Moved' : 'Copied'} ${entry.name}${name === entry.name ? '' : ` as ${name}`}`);
    return true;
  } catch (err) {
    if (partial) {
      // A folder copy that failed midway is removed, so no half copy is left behind.
      await ops.remove(workspaceUri, partial).catch(() => undefined);
      await ops.reload();
    }
    ops.error(err instanceof Error ? err.message : String(err));
    return false;
  }
}
