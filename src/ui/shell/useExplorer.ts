/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useCallback, useEffect, useState } from 'react';
import { list, type FileEntryDTO } from '../../host/files';
import { getMirrorStatus, subscribeMirror } from '../../host/mirror';
import { getWorkspaceIdentity } from '../../host/workspace';
import { useWorkspaceStore } from '../../services/workspaceStore';
import { explorerRootUri, formatFileError, listExplorerRoot, sameEntries } from '../explorer';

/** Explorer tree state: root entries, loaded folders, reveal target and the folder new items go into. */
export function useExplorer(workspaceUri: string | null, setError: (message: string | null) => void) {
  const expanded = useWorkspaceStore((s) => s.expanded);
  const setExpanded = useWorkspaceStore((s) => s.setExpanded);
  const [entries, setEntries] = useState<Array<FileEntryDTO>>([]);
  const [childrenByUri, setChildrenByUri] = useState<Record<string, Array<FileEntryDTO>>>({});
  const [revealUri, setRevealUri] = useState<string | null>(null);
  const [selectedDirUri, setSelectedDirUri] = useState<string | null>(null);

  const refresh = useCallback(async (_tree?: string) => {
    setEntries(await listExplorerRoot(getWorkspaceIdentity()));
  }, []);

  // Any finished sync (open, resume, "Sync Workspace", terminal) can add or drop files: reload
  // the root and every expanded folder so the explorer matches without a relaunch.
  const reloadTree = useCallback(async () => {
    await refresh().catch(() => {});
    const expandedNow = useWorkspaceStore.getState().expanded;
    const open = Object.keys(expandedNow).filter((uri) => expandedNow[uri]);
    const lists = await Promise.all(
      open.map((uri) => list(uri).then((kids) => [uri, kids] as const, () => null)),
    );
    setChildrenByUri((prev) => {
      const next = { ...prev };
      for (const pair of lists) {
        if (pair) {
          next[pair[0]] = pair[1];
        }
      }
      return next;
    });
  }, [refresh]);
  useEffect(() => {
    let wasSyncing = false;
    return subscribeMirror(() => {
      const syncing = !!getWorkspaceIdentity() && getMirrorStatus().syncing === true;
      if (wasSyncing && !syncing) {
        void reloadTree();
      }
      wasSyncing = syncing;
    });
  }, [reloadTree]);

  const onOpenDir = async (entry: FileEntryDTO) => {
    setSelectedDirUri(entry.uri);
    if (expanded[entry.uri]) {
      setExpanded(entry.uri, false);
      return;
    }
    // As VS Code, a folder that was read before opens from memory; its list is refreshed behind it.
    const known = Boolean(childrenByUri[entry.uri]);
    if (known) {
      setExpanded(entry.uri, true);
    }
    try {
      const kids = await list(entry.uri);
      setChildrenByUri((prev) => (sameEntries(prev[entry.uri], kids) ? prev : { ...prev, [entry.uri]: kids }));
      if (!known) {
        setExpanded(entry.uri, true);
      }
      setError(null);
    } catch (err) {
      setExpanded(entry.uri, false);
      setError(formatFileError(err));
    }
  };

  const explorerRoot = (() => {
    const identity = getWorkspaceIdentity();
    return identity ? explorerRootUri(identity) : (workspaceUri ?? '');
  })();

  const resetExplorer = () => {
    setEntries([]);
    setChildrenByUri({});
    setSelectedDirUri(null);
  };

  return {
    entries,
    childrenByUri,
    setChildrenByUri,
    revealUri,
    setRevealUri,
    selectedDirUri,
    setSelectedDirUri,
    refresh,
    reloadTree,
    onOpenDir,
    explorerRoot,
    resetExplorer,
  };
}
