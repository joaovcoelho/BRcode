/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import NativeBRCoreFS from '../../specs/NativeBRCoreFS';
import {posixRootPath, toAbs} from '../core/files';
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

/** Workspace-relative path of a SAF or file:// uri strictly inside the root, else null. */
export function relativeToWorkspace(identity: WorkspaceIdentity, uri: string): string | null {
  const [root, path] = uri.startsWith('file://')
    ? [posixRootPath(identity), toAbs(uri)]
    : [toDisplayPath(identity.folders[0].uri).replace(/\/+$/, ''), toDisplayPath(uri)];
  return path.startsWith(`${root}/`) ? path.slice(root.length + 1) || null : null;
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
  // filesDir/workspaces/<first 16 hex of sha256(treeUri)>, created natively.
  const posixRoot = NativeBRCoreFS.workspacePosixRoot(safTreeUri);
  return {
    id: posixRoot.split('/').filter(Boolean).pop() ?? '',
    folders: [{uri: `brcode-saf:${display}`, name, index: 0}],
    posixRoot: asFileUri(posixRoot),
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
  // Match on the encoded URI, then decode: a decoded tree id holds '/' itself.
  const raw = uri.slice('content://'.length);
  const id = raw.match(/\/document\/([^/]+)$/)?.[1] ?? raw.match(/\/tree\/([^/]+)/)?.[1];
  return id ? decodeURIComponent(id).replace(/^[^:]+:/, '') : decodeURIComponent(raw);
}
