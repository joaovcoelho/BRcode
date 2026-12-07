/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileEntryDTO} from '../../host/files';
import type {WorkspaceIdentity} from '../../core/workspace';
import {discardMessage} from './tabMenu';

/** Runs `run` at once when no closed tab has unsaved edits, else asks once (`confirm`) listing them all. */
export function closeAfterConfirm(
  uris: string[],
  dirtyNames: string[],
  run: () => void,
  confirm: (message: string, onDiscard: () => void) => void,
): void {
  if (!uris.length) {
    return;
  }
  if (dirtyNames.length) {
    confirm(discardMessage(dirtyNames), run);
  } else {
    run();
  }
}

type RelativeOf =(identity: WorkspaceIdentity, uri: string) => string | null;

/** Copies the workspace-relative path of `uri` (never the SAF uri). Returns the status message. */
export function copyTabPath(
  uri: string,
  identity: WorkspaceIdentity | null,
  relativeOf: RelativeOf,
  copy: (text: string) => void,
): string {
  let rel: string | null = null;
  try {
    rel = identity ? relativeOf(identity, uri) : null;
  } catch {
    rel = null;
  }
  if (!rel) {
    return 'No path to copy';
  }
  copy(rel);
  return 'Path copied';
}

/**
 * Walks `segments` (a workspace-relative path split on "/") down from the explorer root. Returns the folders
 * to expand with their children, and the entry at the end of the path (null when a segment is missing).
 */
export async function revealAncestors(
  rootEntries: FileEntryDTO[],
  segments: string[],
  listDir: (uri: string) => Promise<FileEntryDTO[]>,
): Promise<{dirs: Array<{uri: string; kids: FileEntryDTO[]}>; target: FileEntryDTO | null}> {
  const dirs: Array<{uri: string; kids: FileEntryDTO[]}> = [];
  let level = rootEntries;
  for (const [i, name] of segments.entries()) {
    const entry = level.find(e => e.name === name);
    if (!entry) {
      break;
    }
    if (i === segments.length - 1) {
      return {dirs, target: entry};
    }
    if (entry.type !== 'directory') {
      break;
    }
    level = await listDir(entry.uri);
    dirs.push({uri: entry.uri, kids: level});
  }
  return {dirs, target: null};
}
