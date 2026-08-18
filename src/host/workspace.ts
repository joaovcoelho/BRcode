/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import NativeBRCoreFS from '../../specs/NativeBRCoreFS';
import {
  getPublishedIdentity,
  setPublishedIdentity,
  type WorkspaceIdentity,
} from '../core/workspace';
import {useWorkspaceStore} from '../services/workspaceStore';

export type {WorkspaceFolderDTO, WorkspaceIdentity} from '../core/workspace';

export function getWorkspaceIdentity(): WorkspaceIdentity | null {
  return getPublishedIdentity();
}

export async function openFolder(safTreeUri: string): Promise<WorkspaceIdentity> {
  if (!safTreeUri) {
    throw new Error('cancelled');
  }
  const identity = buildIdentity(safTreeUri);
  publish(identity);
  return identity;
}

export async function resumeFolder(): Promise<WorkspaceIdentity | null> {
  const last = NativeBRCoreFS.getLastTreeUri();
  if (!last || !NativeBRCoreFS.hasPersistedPermission(last)) {
    return null;
  }
  return openFolder(last);
}

export async function closeFolder(): Promise<void> {
  publish(null);
}

export function toFileUri(uri: string): string {
  if (uri.startsWith('file://')) {
    return uri;
  }
  const identity = getPublishedIdentity();
  const root = identity?.posixRoot ?? asFileUri(NativeBRCoreFS.posixRoot());
  const folderPath = identity ? toDisplayPath(identity.folders[0].uri) : '';
  const display = toDisplayPath(uri);
  const rel =
    folderPath && (display === folderPath || display.startsWith(`${folderPath}/`))
      ? display.slice(folderPath.length)
      : display;
  const rootPath = root.replace(/^file:\/\//, '').replace(/\/$/, '');
  return rel ? `file://${rootPath}${rel.startsWith('/') ? rel : `/${rel}`}` : root;
}

export function toDisplayPath(uri: string): string {
  if (uri.startsWith('file://')) {
    return decodeURIComponent(uri.slice('file://'.length));
  }
  let rest = uri.startsWith('brcode-saf:') ? uri.slice('brcode-saf:'.length) : uri;
  if (rest.startsWith('content://')) {
    rest = contentDisplayPath(rest);
  }
  return `/${rest.replace(/^\/+/, '')}`;
}

function publish(next: WorkspaceIdentity | null): void {
  setPublishedIdentity(next);
  useWorkspaceStore.setState({identity: next});
  if (next) {
    console.log('[G-URI]', JSON.stringify(next));
  }
}

function buildIdentity(safTreeUri: string): WorkspaceIdentity {
  const display = toDisplayPath(safTreeUri);
  const name = display.split('/').filter(Boolean).pop() ?? 'folder';
  return {
    id: stableId(safTreeUri),
    folders: [{uri: `brcode-saf:${display}`, name, index: 0}],
    posixRoot: asFileUri(NativeBRCoreFS.posixRoot()),
    safTreeUri,
    // ponytail: always mirror; posix-direct when Native/02 can stat a real path
    policy: 'mirror',
  };
}

function asFileUri(absPath: string): string {
  if (absPath.startsWith('file://')) {
    return absPath;
  }
  return `file://${absPath.startsWith('/') ? absPath : `/${absPath}`}`;
}

function contentDisplayPath(uri: string): string {
  const decoded = decodeURIComponent(uri.slice('content://'.length));
  const document = decoded.match(/\/document\/(.+)$/);
  const tree = decoded.match(/\/tree\/([^/]+)/);
  const raw = document?.[1] ?? tree?.[1] ?? decoded;
  return raw.replace(/^[^:]+:/, '');
}

// ponytail: 31-hash; crypto.subtle if collisions matter
function stableId(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 0x100000000;
  }
  return hash.toString(16).padStart(8, '0');
}
