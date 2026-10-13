/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { getServices } from '../core';
import { IWorkingCopyService, type UntitledBuffer } from '../core/workingCopy';
import { toAbs } from '../core/files';
import { write } from './files';
import { syncFile } from './mirror';
import { getWorkspaceIdentity, toDisplayPath, toFileUri, type WorkspaceIdentity } from './workspace';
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

export async function saveActive(req: { uri: string; text: string }): Promise<SaveActiveResult> {
  if (isUntitled(req.uri)) {
    markDirty(req.uri, true);
    return { ok: false, untitled: true };
  }
  // KTD4 save path: buffer -> POSIX, then that one file -> SAF.
  const identity = getWorkspaceIdentity();
  const mirrored = identity?.policy === 'mirror' && !!identity.safTreeUri;
  // Fail closed before writing: a tab from a previously open folder must not land in this one.
  if (mirrored && !inWorkspace(req.uri, identity)) {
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
  if (!mirrored) {
    markDirty(req.uri, false);
    return { ok: true };
  }
  const root = toAbs(identity.posixRoot).replace(/\/+$/, '');
  const report = await syncFile(toAbs(target).slice(root.length + 1));
  const failure = report.aborted ?? report.errors[0]?.reason;
  if (failure) {
    markDirty(req.uri, true);
    throw new Error(failure);
  }
  markDirty(req.uri, false);
  return report.conflicts[0] ? { ok: true, conflict: report.conflicts[0] } : { ok: true };
}

// toFileUri maps a SAF uri outside the folder to posixRoot + its whole path, so check the source uri.
function inWorkspace(uri: string, identity: WorkspaceIdentity): boolean {
  if (uri.startsWith('file://')) {
    return toAbs(uri).startsWith(`${toAbs(identity.posixRoot).replace(/\/+$/, '')}/`);
  }
  const folder = toDisplayPath(identity.folders[0].uri).replace(/\/+$/, '');
  return toDisplayPath(uri).startsWith(`${folder}/`);
}
