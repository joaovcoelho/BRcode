/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {FileError, create, list, mkdir, type FileEntryDTO} from '../host/files';
import {filesExcluded} from '../core/search';
import {getWorkspaceIdentity, relativeToWorkspace, type WorkspaceIdentity} from '../host/workspace';

export const EXPLORER_HEADER = {
  newFile: 'explorer-new-file',
  newFolder: 'explorer-new-folder',
  collapse: 'explorer-collapse',
  refresh: 'explorer-refresh',
} as const;

/** The explorer's name prompt: a folder is always mkdir, never a 0-byte file (R13). */
export function createNamed(kind: 'file' | 'folder', parentUri: string, name: string): Promise<FileEntryDTO> {
  return kind === 'folder' ? mkdir(parentUri, name) : create(parentUri, name);
}

export function explorerRootUri(identity: WorkspaceIdentity): string {
  // ponytail: brcode-saf: folder uri is display; C-FILE list needs the grant or posix
  return identity.safTreeUri ?? identity.folders[0]?.uri ?? identity.posixRoot;
}

/** A folder's rows, without what files.exclude hides (VS Code: .git and others). */
export async function listShown(dirUri: string): Promise<FileEntryDTO[]> {
  const identity = getWorkspaceIdentity();
  const excluded = filesExcluded();
  return (await list(dirUri)).filter(e => !identity || !excluded(relativeToWorkspace(identity, e.uri) ?? e.name));
}

export function listExplorerRoot(
  identity?: WorkspaceIdentity | null,
): Promise<FileEntryDTO[]> {
  const id = identity ?? getWorkspaceIdentity();
  if (!id) {
    return Promise.reject(new FileError('PERM', 'no workspace'));
  }
  return listShown(explorerRootUri(id));
}

/** True when a new listing shows the same rows in the same order, so the tree can keep the ones it has. */
export function sameEntries(before: FileEntryDTO[] | undefined, now: FileEntryDTO[]): boolean {
  return before?.length === now.length && now.every((e, i) => e.uri === before[i].uri && e.type === before[i].type && e.name === before[i].name);
}

export function editorTab(entry: {uri: string; name: string}): {uri: string; name: string} {
  return {uri: entry.uri, name: entry.name};
}

export function formatFileError(err: unknown): string {
  if (err instanceof FileError) {
    return `${err.code}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}

/** `name` if no sibling has it, else VS Code's "a copy.txt", "a copy 2.txt", ... */
export function freeName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) {
    return name;
  }
  const dot = name.lastIndexOf('.');
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 1; ; n++) {
    const next = `${base} copy${n > 1 ? ` ${n}` : ''}${ext}`;
    if (!taken.has(next)) {
      return next;
    }
  }
}

type TreeOps = {
  list: (dirUri: string) => Promise<FileEntryDTO[]>;
  mkdir: (dirUri: string, name: string) => Promise<FileEntryDTO>;
  copyFile: (uri: string, destDirUri: string, name: string) => Promise<FileEntryDTO>;
};

/** Copies a file, or a folder with everything in it, into `destDir` as `name`. */
export async function copyTree(entry: FileEntryDTO, destDir: string, name: string, ops: TreeOps): Promise<FileEntryDTO> {
  if (entry.type === 'file') {
    return ops.copyFile(entry.uri, destDir, name);
  }
  const made = await ops.mkdir(destDir, name);
  for (const child of await ops.list(entry.uri)) {
    await copyTree(child, made.uri, child.name, ops);
  }
  return made;
}
