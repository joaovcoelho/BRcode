/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getServices} from '../core';
import {IFileService, asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity, type WorkspaceIdentity} from '../core/workspace';

export type MirrorStatusDTO = {
  policy: 'mirror' | 'posix-direct';
  posixRoot: string;
  safTreeUri: string | null;
  dirty: boolean;
  lastSyncError?: string;
};

let dirty = false;
let lastSyncError: string | undefined;

export function markMirrorDirty(): void {
  dirty = true;
}

export function getMirrorStatus(): MirrorStatusDTO {
  const identity = requireIdentity();
  const status: MirrorStatusDTO = {
    policy: identity.policy,
    posixRoot: identity.posixRoot,
    safTreeUri: identity.safTreeUri,
    dirty,
  };
  if (lastSyncError) {
    status.lastSyncError = lastSyncError;
  }
  return status;
}

export async function syncFromSaf(): Promise<void> {
  const identity = requireIdentity();
  if (identity.policy === 'posix-direct' || !identity.safTreeUri) {
    dirty = false;
    lastSyncError = undefined;
    return;
  }
  try {
    const files = getServices().get(IFileService);
    const root = toAbs(identity.posixRoot);
    await mirrorWalk(identity.safTreeUri, '', async (rel, uri) => {
      const text = (await files.read(uri)).text;
      await files.write({uri: asFileUri(`${root}/${rel}`), text, encoding: 'utf8'});
    });
    dirty = false;
    lastSyncError = undefined;
    console.log('[G-MIRROR]', JSON.stringify(getMirrorStatus()));
  } catch (err) {
    lastSyncError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

export async function syncToSaf(): Promise<void> {
  const identity = requireIdentity();
  if (identity.policy === 'posix-direct' || !identity.safTreeUri) {
    dirty = false;
    lastSyncError = undefined;
    return;
  }
  try {
    const files = getServices().get(IFileService);
    const root = toAbs(identity.posixRoot);
    const safByRel = new Map<string, string>();
    await mirrorWalk(identity.safTreeUri, '', async (rel, uri) => {
      safByRel.set(rel, uri);
    });
    const posixRels = new Set<string>();
    await mirrorWalk(asFileUri(root), '', async (rel, uri) => {
      posixRels.add(rel);
      const text = (await files.read(uri)).text;
      const dest = safByRel.get(rel) ?? (await files.create(identity.safTreeUri as string, rel)).uri;
      await files.write({uri: dest, text, encoding: 'utf8'});
    });
    for (const [rel, uri] of safByRel) {
      if (!posixRels.has(rel)) {
        await files.remove(uri);
      }
    }
    dirty = false;
    lastSyncError = undefined;
    console.log('[G-MIRROR]', JSON.stringify(getMirrorStatus()));
  } catch (err) {
    lastSyncError = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

async function mirrorWalk(
  dirUri: string,
  prefix: string,
  visit: (rel: string, uri: string) => Promise<void>,
): Promise<void> {
  const files = getServices().get(IFileService);
  for (const entry of await files.list(dirUri)) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.type === 'directory') {
      await mirrorWalk(entry.uri, rel, visit);
    } else {
      await visit(rel, entry.uri);
    }
  }
}

function requireIdentity(): WorkspaceIdentity {
  const identity = getPublishedIdentity();
  if (!identity) {
    throw new Error('no workspace');
  }
  return identity;
}
