/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { getServices } from '../core';
import { inAllowedFolder } from '../core/files';
import { IWorkingCopyService, type UntitledBuffer } from '../core/workingCopy';
import { isUserSettingsUri, writeUserSettings } from './configuration';
import { write } from './files';
import { adoptFile, syncFile } from './mirror';
import { getWorkspaceIdentity, relativeToWorkspace, toFileUri } from './workspace';
import { useWorkspaceStore } from '../services/workspaceStore';

/** `conflict`: the SAF copy changed underneath; the buffer was saved as this workspace-relative path. */
export type SaveActiveResult = { ok: true; conflict?: string } | { ok: false; untitled: true };

export function isUntitled(uri: string): boolean {
  return uri.startsWith('untitled:');
}

export function markDirty(uri: string, dirty: boolean): void {
  getServices().get(IWorkingCopyService).markDirty(uri, dirty);
  const selected = useWorkspaceStore.getState().selectedUri;
  if (!selected || selected === uri) {
    useWorkspaceStore.getState().setDirty(dirty);
  }
}

export function isDirty(uri?: string): boolean {
  return getServices().get(IWorkingCopyService).isDirty(uri);
}

export function openUntitled(): UntitledBuffer {
  return getServices().get(IWorkingCopyService).openUntitled();
}

/** Call after a file is read into the editor: without it the first save of a file another app wrote is a conflict. */
export async function syncOpened(uri: string): Promise<void> {
  const identity = getWorkspaceIdentity();
  const rel = identity?.policy === 'mirror' && identity.safTreeUri ? relativeToWorkspace(identity, uri) : null;
  if (rel !== null) {
    await adoptFile(rel);
  }
}

export async function saveActive(req: { uri: string; text: string }): Promise<SaveActiveResult> {
  if (isUntitled(req.uri)) {
    markDirty(req.uri, true);
    return { ok: false, untitled: true };
  }
  if (isUserSettingsUri(req.uri)) {
    try {
      await writeUserSettings(req.text);
    } catch (err) {
      markDirty(req.uri, true);
      throw err;
    }
    markDirty(req.uri, false);
    return { ok: true };
  }
  // KTD4 save path: buffer -> POSIX, then that one file -> SAF.
  const identity = getWorkspaceIdentity();
  const mirrored = identity?.policy === 'mirror' && !!identity.safTreeUri;
  // Fail closed before writing: a tab from a previously open folder must not land in this one.
  // Check the source uri: toFileUri maps a SAF uri outside the folder to posixRoot + its whole path.
  const rel = mirrored ? relativeToWorkspace(identity, req.uri) : null;
  if (mirrored && rel === null && !inAllowedFolder(req.uri)) {
    markDirty(req.uri, true);
    throw new Error(`outside the workspace: ${req.uri}`);
  }
  const target = mirrored ? toFileUri(req.uri) : req.uri;
  try {
    await write({ uri: target, text: req.text, encoding: 'utf8' });
  } catch (err) {
    markDirty(req.uri, true);
    throw err;
  }
  if (rel === null) {
    markDirty(req.uri, false);
    return { ok: true };
  }
  const report = await syncFile(rel);
  const failure = report.aborted ?? report.errors[0]?.reason;
  if (failure) {
    markDirty(req.uri, true);
    throw new Error(failure);
  }
  markDirty(req.uri, false);
  return report.conflicts[0] ? { ok: true, conflict: report.conflicts[0] } : { ok: true };
}
