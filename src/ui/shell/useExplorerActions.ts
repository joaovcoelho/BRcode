/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef, useState, type MutableRefObject} from 'react';
import {clipboard} from '../../host/app';
import {list, mkdir, type FileEntryDTO} from '../../host/files';
import {getWorkspaceIdentity, relativeToWorkspace} from '../../host/workspace';
import type {createFileService} from '../../services/HeadlessHost';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {createNamed, explorerRootUri, listShown} from '../explorer';
import {languageOf} from '../languageOf';
import type {GroupId, useEditorTabs} from '../useEditorTabs';
import type {DeleteRequest, NameKind} from './Dialogs';
import type {MenuItem} from './DropTray';
import {copyTabPath} from './tabActions';
import {hasPreview, isHtml} from './tabMenu';
import {transfer as transferEntry} from './transfer';
import {isInside, movedUri} from './treeDrag';
import type {useExplorer} from './useExplorer';

type Context = {
  workspaceUri: string | null;
  selectedUri: string | null;
  selectedUriRef: MutableRefObject<string | null>;
  files: () => ReturnType<typeof createFileService>;
  editorTabs: typeof useEditorTabs.getState;
  loadFile: (entry: {uri: string; name: string}) => Promise<void>;
  openPreview: (entry: {uri: string; name: string}) => Promise<void>;
  openInBrowser: (entry: {uri: string; name: string}) => Promise<void>;
  deleteEverywhere: (uri: string) => void;
  cancelAutoSave: () => void;
  setSelectedUri: (uri: string) => void;
  setLang: (lang: string) => void;
  bufferUri: (uri: string, group?: GroupId) => void;
  setStatus: (text: string) => void;
  setError: (message: string | null) => void;
  setNameKind: (kind: NameKind) => void;
  setNameValue: (value: string) => void;
  explorer: ReturnType<typeof useExplorer>;
};

export const BUSY_STATUS = 'Wait for the current move or copy to finish';

/** Explorer actions: clipboard, move/copy, delete, create, rename and the row menu. */
export function useExplorerActions({
  workspaceUri,
  selectedUri,
  selectedUriRef,
  files,
  editorTabs,
  loadFile,
  openPreview,
  openInBrowser,
  deleteEverywhere,
  cancelAutoSave,
  setSelectedUri,
  setLang,
  bufferUri,
  setStatus,
  setError,
  setNameKind,
  setNameValue,
  explorer,
}: Context) {
  const {
    entries,
    childrenByUri,
    setChildrenByUri,
    selectedDirUri,
    setSelectedDirUri,
    refresh,
    reloadTree,
    explorerRoot,
    resetExplorer,
  } = explorer;
  const setExpanded = useWorkspaceStore((s) => s.setExpanded);
  // Explorer Cut/Copy: the file Paste copies (and, for Cut, removes from its folder).
  const [explorerClip, setExplorerClip] = useState<{ entry: FileEntryDTO; cut: boolean } | null>(null);
  // A rename started from an Explorer row; null renames the open file.
  const renameTarget = useRef<FileEntryDTO | null>(null);
  const transferring = useRef(false);
  const [deleteRequest, setDeleteRequest] = useState<DeleteRequest | null>(null);

  /** Asks first; the delete is refused while a move or copy runs. */
  const askDelete = (title: string, message: string, remove: () => Promise<void>) =>
    setDeleteRequest({
      title,
      message,
      onDelete: () => {
        if (transferring.current) {
          setStatus(BUSY_STATUS);
          return;
        }
        void remove().catch((err) => setError(err instanceof Error ? err.message : String(err)));
      },
    });

  /** The tree and the clip belong to the open folder. */
  const resetFolder = () => {
    resetExplorer();
    setExplorerClip(null);
  };

  /** Rejects on a cancelled picker, which leaves the tree and the clip as they are. */
  const pickFolder = async () => {
    const uri = await files().pickTree();
    resetFolder();
    return uri;
  };

  /** A file or folder now lives at `to`: its tabs (and every tab inside a folder) and the open file follow. */
  const movedTo = (from: string, to: { uri: string; name: string }) => {
    const {active} = editorTabs();
    for (const tab of editorTabs().tabs) {
      const uri = movedUri(tab.uri, from, to.uri);
      if (uri) {
        editorTabs().rename(tab.uri, { ...tab, uri, name: tab.uri === from ? to.name : tab.name });
      }
    }
    const current = selectedUriRef.current;
    const open = current ? movedUri(current, from, to.uri) : null;
    if (open) {
      setSelectedUri(open);
      if (current === from) {
        setLang(languageOf(to.name));
      }
    }
    ([0, 1] as const).forEach((group) => {
      const shown = active[group];
      const uri = shown ? movedUri(shown, from, to.uri) : null;
      if (uri) {
        bufferUri(uri, group);
      }
    });
  };

  const deleteEntry = (entry: FileEntryDTO) => {
    if (!workspaceUri) {
      return;
    }
    const folder = entry.type === 'directory';
    askDelete(
      folder ? 'Delete folder?' : 'Delete file?',
      folder ? `${entry.name} and its contents will be removed.` : entry.name,
      async () => {
        await files().remove(workspaceUri, entry.uri);
        for (const tab of editorTabs().tabs.filter((t) => isInside(t.uri, entry.uri))) {
          if (tab.uri === selectedUriRef.current) {
            cancelAutoSave();
          }
          deleteEverywhere(tab.uri);
        }
        await reloadTree();
        setStatus(`Deleted ${entry.name}`);
      },
    );
  };

  const transfer = async (entry: FileEntryDTO, dir: string, cut: boolean) => {
    const run = () =>
      transferEntry(
        { entry, dir, cut, workspaceUri, explorerRoot, selectedUri: () => selectedUriRef.current, entries, childrenByUri },
        {
          list,
          mkdir,
          copy: (root, uri, destDir, name) => files().copy(root, uri, destDir, name),
          remove: (root, uri) => files().remove(root, uri),
          cancelAutoSave: cancelAutoSave,
          onMoved: movedTo,
          expand: (uri) => setExpanded(uri, true),
          reload: reloadTree,
          status: setStatus,
          error: setError,
        },
      );
    // A folder dropped into itself is refused before any file work: no lock, and it keeps its own message.
    if (!workspaceUri || (entry.type === 'directory' && isInside(dir, entry.uri))) {
      return run();
    }
    if (transferring.current) {
      setStatus(BUSY_STATUS);
      return false;
    }
    transferring.current = true;
    try {
      return await run();
    } finally {
      transferring.current = false;
    }
  };

  const pasteInto = async (dir: string) => {
    if (explorerClip) {
      const done = await transfer(explorerClip.entry, dir, explorerClip.cut);
      if (done && explorerClip.cut) {
        setExplorerClip(null);
      }
    }
  };

  /** VS Code's Explorer context menu groups, limited to what the file service can do. */
  const explorerMenu = (entry: FileEntryDTO, parentUri: string): MenuItem[][] => {
    const dir = entry.type === 'directory' ? entry.uri : parentUri || explorerRoot;
    const askName = (kind: 'file' | 'folder') => {
      setSelectedDirUri(dir);
      setNameKind(kind);
      setNameValue('');
    };
    const clip = (cut: boolean) => {
      setExplorerClip({ entry, cut });
      setStatus(`${cut ? 'Cut' : 'Copied'} ${entry.name}: long press a folder to paste`);
    };
    return [
      ...(entry.type === 'file' && hasPreview(entry.name) ? [[
        { label: 'Open Preview', onPress: () => void openPreview(entry) },
        ...(isHtml(entry.name) ? [{ label: 'Open in External Browser', onPress: () => void openInBrowser(entry) }] : []),
      ]] : []),
      [
        { label: 'New File...', onPress: () => askName('file') },
        { label: 'New Folder...', onPress: () => askName('folder') },
      ],
      [
        { label: 'Cut', onPress: () => clip(true) },
        { label: 'Copy', onPress: () => clip(false) },
        ...(explorerClip ? [{ label: `Paste ${explorerClip.entry.name}`, onPress: () => void pasteInto(dir) }] : []),
      ],
      [
        {
          label: 'Copy Relative Path',
          onPress: () => setStatus(copyTabPath(entry.uri, getWorkspaceIdentity(), relativeToWorkspace, clipboard)),
        },
      ],
      [
        {
          label: 'Rename...',
          onPress: () => {
            renameTarget.current = entry;
            setNameKind('rename');
            setNameValue(entry.name);
          },
        },
        { label: 'Delete', onPress: () => deleteEntry(entry) },
      ],
    ];
  };

  /** New File / New Folder in the selected folder (the root when none is). */
  const createEntry = async (kind: 'file' | 'folder', name: string) => {
    const identity = getWorkspaceIdentity();
    const parent = selectedDirUri ?? (identity ? explorerRootUri(identity) : workspaceUri);
    if (!workspaceUri || !parent) {
      return;
    }
    const revealParent = async (dir: string) => {
      const identityNow = getWorkspaceIdentity();
      const root = identityNow ? explorerRootUri(identityNow) : workspaceUri;
      if (!dir || dir === root) {
        await refresh(workspaceUri);
        return;
      }
      const kids = await listShown(dir);
      setChildrenByUri((prev) => ({...prev, [dir]: kids}));
      setExpanded(dir, true);
    };
    const created = await createNamed(kind, parent, name);
    if (kind === 'file') {
      await Promise.all([revealParent(parent), loadFile(created)]);
    } else {
      await revealParent(parent);
    }
  };

  /** Renames the row the rename started from, or else the open file. */
  const renameEntry = async (name: string) => {
    const old = renameTarget.current?.uri ?? selectedUri;
    if (!workspaceUri || !old) {
      return;
    }
    renameTarget.current = null;
    if (transferring.current) {
      setStatus(BUSY_STATUS);
      return;
    }
    const next = await files().rename(workspaceUri, old, name);
    movedTo(old, {uri: next, name});
    await reloadTree();
    setStatus(`Renamed to ${name}`);
  };

  return {
    renameTarget,
    transfer,
    explorerMenu,
    createEntry,
    renameEntry,
    pickFolder,
    resetFolder,
    askDelete,
    deleteDialogProps: {request: deleteRequest, onClose: () => setDeleteRequest(null)},
  };
}
