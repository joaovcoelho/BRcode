/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { getServices } from '../core';
import { IWorkingCopyService, type UntitledBuffer } from '../core/workingCopy';
import { write } from './files';
import { syncFromSaf, syncToSaf } from './mirror';
import { useWorkspaceStore } from '../services/workspaceStore';

export type SaveActiveResult = { ok: true } | { ok: false; untitled: true };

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
  try {
    await write({ uri: req.uri, text: req.text, encoding: 'utf8' });
  } catch (err) {
    markDirty(req.uri, true);
    throw err;
  }
  try {
    if (req.uri.startsWith('file:')) {
      await syncToSaf();
    } else {
      await syncFromSaf();
    }
  } catch {
    // ponytail: write already resolved; mirror lag is Native/02
  }
  markDirty(req.uri, false);
  return { ok: true };
}
