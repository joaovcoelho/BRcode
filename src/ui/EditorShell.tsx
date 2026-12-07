/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  PanResponder,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createFileService } from '../services/HeadlessHost';
import { useWorkspaceStore } from '../services/workspaceStore';
import type { FileEntry } from '../services/vscode-types';
import { SAVE_FILE_COMMAND_ID, executeCommand } from '../host/commands';
import { list, read, type FileEntryDTO } from '../host/files';
import { getMirrorStatus, subscribeMirror, syncWorkspace } from '../host/mirror';
import {
  closeFolder as unpublishFolder,
  getWorkspaceIdentity,
  openFolder as publishFolder,
  relativeToWorkspace,
  resumeFolder,
  toFileUri,
} from '../host/workspace';
import { isUntitled, openUntitled, saveActive } from '../host/workingCopy';
import { contributedLanguage, customEditorPatterns } from '../host/extensions';
import {
  createWebview,
  customEditorHtml,
  disposeWebview,
  matchesCustomEditor,
  type WebviewDTO,
} from '../host/webview';
import { continueDebug, getBreakpoints, stopDebug } from '../host/debug';
import { startExtHost, stopExtHost, syncExtHostDocument } from '../host/extHost';
import { publishDirty, publishEditor, publishSaved, watchEditorTabs } from '../host/editors';
import { setEditorBridge } from '../services/editorBridge';
import { diff as scmDiff, refreshScm, type ScmChangeDTO } from '../host/scm';
import { runActive, runFailureMessage } from '../host/run';
import { clipboard, moveTaskToBack } from '../host/app';
import { DeviceCheck, deviceCheckWillAutoOpen } from './DeviceCheck';
import { UpdateDialog } from './UpdateDialog';
import { checkForUpdates } from '../host/updates';
import { baseStat, flushHotExit, loadHotExit, scheduleHotExit, staleUris } from '../host/hotExit';
import { chromeTokens } from '../host/themes';
import type { SaveAck } from './monaco/protocol';
import { HoverOverlay } from './hover';
import { EmptyWorkspace } from './EmptyWorkspace';
import {
  createNamed,
  editorTab,
  explorerRootUri,
  formatFileError,
  listExplorerRoot,
} from './explorer';
import { ActivityBar } from './ActivityBar';
import { languageOf } from './languageOf';
import {
  DEFAULT_PANEL_FRACTION,
  DEFAULT_PANEL_HEIGHT,
  type ActivityId,
  backTarget,
  clampPanelHeight,
  dismissSidebarAfterPick,
  isSecondBack,
  openExplorer,
  toLayoutDTO,
  useKeyboardInset,
} from './layout';
import { isUserSettingsUri, onConfigurationChange, readUserSettings, userSettingsUri } from '../host/configuration';
import { monacoOptionsFor, wordWrapSetting, wrapStateFor } from './layout/monacoOptions';
import { useLayoutMode } from './layout/policy';
import { Drawer } from './overlays/Drawer';
import { EdgeSwipe } from './overlays/EdgeSwipe';
import { Palette } from './overlays/Palette';
import { useExtensionFocus } from '../services/extensionFocus';
import { ExtensionProgress, ExtensionRequests, QuickInput } from './overlays/QuickInput';
import type { MonacoHandle } from './MonacoEditor';
import { nameOf } from './ScmView';
import { ExtraKeys } from './ExtraKeys';
import { useEditorTabs, useHotExit } from './useEditorTabs';
import { toggleTerminalPanel, type PanelTabId } from './panelHost';
import { EditorArea } from './shell/EditorArea';
import {
  CodeActionsDialog,
  LicensesDialog,
  NameDialog,
  QuickOpenDialog,
  SymbolDialog,
  TaskDialog,
  VsixDialog,
  type NameKind,
} from './shell/Dialogs';
import { PanelArea, PanelHandle, stepPanelHeight } from './shell/PanelArea';
import { SidebarPane } from './shell/SidebarPane';
import { useOpenViews } from './shell/useOpenViews';
import { StatusBar } from './shell/StatusBar';
import { StatusItemsDialog } from './shell/StatusItemsDialog';
import { useShared } from './shell/styles';
import { closeAfterConfirm, copyTabPath, revealAncestors } from './shell/tabActions';
import { dirtyNamesAmong, tabsToClose, type CloseMode } from './shell/tabMenu';
import { TitleBar } from './shell/TitleBar';
import { WorkbenchMenu } from './shell/WorkbenchMenu';
import { useKeybindings } from './shell/useKeybindings';
import { changedOnDisk, isInternalPath, autoSaveMode, useAutoSave } from './shell/useAutoSave';
import { STATUS_TOAST_MS, useToasts } from './shell/useToasts';
import { useSettings } from './shell/useSettings';
import { SettingsView } from './SettingsView';
import { useWorkbenchFeeds } from './shell/useWorkbenchFeeds';
import { useTerminal } from './shell/useTerminal';
import { useWorkbenchCommands } from './shell/useWorkbenchCommands';
import { useWorkspaceSearch } from './shell/useWorkspaceSearch';

export function EditorShell() {
  const monaco = useRef<MonacoHandle>(null);
  const filesRef = useRef<ReturnType<typeof createFileService> | null>(null);
  const files = () => {
    if (!filesRef.current) {
      filesRef.current = createFileService();
    }
    return filesRef.current;
  };
  const workspaceUri = useWorkspaceStore((s) => s.workspaceUri);
  const selectedUri = useWorkspaceStore((s) => s.selectedUri);
  const dirty = useWorkspaceStore((s) => s.dirty);
  const expanded = useWorkspaceStore((s) => s.expanded);
  const setWorkspaceUri = useWorkspaceStore((s) => s.setWorkspaceUri);
  const setSelectedUri = useWorkspaceStore((s) => s.setSelectedUri);
  const setDirty = useWorkspaceStore((s) => s.setDirty);
  const setExpanded = useWorkspaceStore((s) => s.setExpanded);
  const collapseExpanded = useWorkspaceStore((s) => s.collapseExpanded);
  const reset = useWorkspaceStore((s) => s.reset);
  const [entries, setEntries] = useState<Array<FileEntryDTO>>([]);
  const [childrenByUri, setChildrenByUri] = useState<Record<string, Array<FileEntryDTO>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saveArmed, setSaveArmed] = useState(false);
  const { toasts, setStatus, dismiss: dismissToast } = useToasts();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeActivity, setActiveActivity] = useState<ActivityId>('explorer');
  const focusedExtension = useExtensionFocus((s) => s.extensionId);
  useEffect(() => {
    if (focusedExtension) {
      setActiveActivity('extensions');
      setSidebarOpen(true);
    }
  }, [focusedExtension]);
  useEffect(() => {
    useExtensionFocus.setState({ drawerOpen: sidebarOpen, extensionsOpen: sidebarOpen && activeActivity === 'extensions' });
  }, [sidebarOpen, activeActivity]);
  const { width, height } = useWindowDimensions();
  const layoutMode = useLayoutMode();
  const orientation = layoutMode === 'code' ? 'landscape' : 'portrait';
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const usableHeight = height - insets.top - insets.bottom;
  // ponytail: dragged height lives in state only; persist it in user settings if people ask.
  const [panelPx, setPanelPx] = useState<number | null>(null);
  const panelHeight = clampPanelHeight(
    panelPx ?? Math.round(usableHeight * DEFAULT_PANEL_FRACTION),
    usableHeight,
    keyboard,
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTabId>('terminal');
  const panelDrag = useRef({ start: 0, height: 0 });
  panelDrag.current.height = panelHeight;
  const panelResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        panelDrag.current.start = panelDrag.current.height;
      },
      onPanResponderMove: (_e, g) => setPanelPx(panelDrag.current.start - g.dy),
    }),
  ).current;

  const terminal = useTerminal({
    width,
    panelHeight,
    panelHeightRef: panelDrag,
    panelOpen,
    panelTab,
    workspaceUri,
    probe: (command) => files().runCommand(command),
    setStatus,
    setError,
  });
  const runAfterSave = useRef<string | null>(null);
  const [nameKind, setNameKind] = useState<NameKind>(null);
  const [nameValue, setNameValue] = useState('');
  const [lang, setLang] = useState('plaintext');
  const [bootDone, setBootDone] = useState(false);
  const tabs = useEditorTabs((s) => s.tabs);
  const dirtyBuffers = useEditorTabs((s) => s.dirty);
  const stale = useEditorTabs((s) => s.stale);
  const pinned = useEditorTabs((s) => s.pinned);
  const [statusItemsOpen, setStatusItemsOpen] = useState(false);
  const [revealUri, setRevealUri] = useState<string | null>(null);
  const editorTabs = useEditorTabs.getState;
  useHotExit();
  const restoreRef = useRef(async () => {});
  // Monaco is unmounted while the welcome view shows; work for it waits here until it is ready.
  const pendingEditor = useRef<((m: MonacoHandle) => void) | null>(null);
  const withEditor = (fn: (m: MonacoHandle) => void) => {
    if (monaco.current) {
      fn(monaco.current);
    } else {
      pendingEditor.current = fn;
    }
  };
  const [line, setLine] = useState(1);
  const [editorFocused, setEditorFocused] = useState(false);
  const [col, setCol] = useState(1);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickFiles, setQuickFiles] = useState<Array<FileEntry>>([]);
  const search = useWorkspaceSearch(workspaceUri, setError);
  const onHardwareKey = useKeybindings(workspaceUri);
  const wrapSetting = wordWrapSetting();
  const [wrapOn, setWrapOn] = useState(() => wrapStateFor(wrapSetting));
  const [selectedDirUri, setSelectedDirUri] = useState<string | null>(null);
  const settings = useSettings(monaco, () => {
    const uri = userSettingsUri();
    if (uri) {
      void loadFile({ uri, name: 'settings.json' });
    }
  });
  const {fontSize, bumpFont} = settings;
  const [deviceCheckOpen, setDeviceCheckOpen] = useState(false);
  const [launchCardsDone, setLaunchCardsDone] = useState(() => !deviceCheckWillAutoOpen());
  useEffect(() => {
    void checkForUpdates({manual: false});
  }, []);
  // Transient "<file> (Diff)" tab over the buffer editor (U5); Back closes it.
  const [diffName, setDiffName] = useState<string | null>(null);
  const [activeWebview, setActiveWebview] = useState<WebviewDTO | null>(null);
  const lineRef = useRef(1);
  const colRef = useRef(1);
  const selectedUriRef = useRef(selectedUri);
  lineRef.current = line;
  colRef.current = col;
  selectedUriRef.current = selectedUri;
  const feeds = useWorkbenchFeeds({ activeActivity, workspaceUri, selectedUri, monaco, selectedUriRef });
  const { scm, debugStopped, breakLines, setBreakLines } = feeds;
  const { webviewPanels, extPanelHandle, setExtPanelHandle } = feeds;
  const openViews = useOpenViews();
  const { select: selectOpenView } = openViews;
  const clearExtTabs = () => {
    setExtPanelHandle(null);
    selectOpenView(null);
  };
  // A panel that takes focus (new, or picked) leaves no view tab active.
  useEffect(() => {
    if (extPanelHandle) {
      selectOpenView(null);
    }
  }, [extPanelHandle, selectOpenView]);
  // The tab Monaco shows; the extension host sees no editor for the welcome page, a webview or a diff.
  const activeTextUri = selectedUri && !activeWebview && !extPanelHandle && !openViews.activeId && !diffName ? selectedUri : null;
  const activeTextRef = useRef(activeTextUri);
  activeTextRef.current = activeTextUri;
  const saveWaiter = useRef<((ok: boolean) => void) | null>(null);
  const onSaveRef = useRef<() => boolean>(() => false);
  const silentSave = useRef(false);
  const saveArmedRef = useRef(saveArmed);
  saveArmedRef.current = saveArmed;
  /** Every save starts here, so a silent (autosave) flag cannot outlive its request. */
  const requestSave = (silent: boolean) => {
    silentSave.current = silent;
    saveArmedRef.current = true;
    setSaveArmed(true);
    monaco.current?.requestSave();
  };
  const autoSave = useAutoSave({
    getState: () => {
      const uri = activeTextRef.current;
      return uri
        ? {
            dirty: useWorkspaceStore.getState().dirty,
            stale: !!useEditorTabs.getState().stale[uri],
            untitled: isUntitled(uri),
            saving: saveArmedRef.current,
            // settings.json refuses half-typed JSON, so autosave would raise an error every pause.
            internal: isInternalPath(uri) || isUserSettingsUri(uri),
          }
        : null;
    },
    save: async () => {
      const uri = activeTextRef.current;
      if (!uri) {
        return;
      }
      if (await changedOnDisk(uri, useEditorTabs.getState().dirty[uri], baseStat)) {
        useEditorTabs.getState().markStale(uri);
        return;
      }
      if (activeTextRef.current === uri && !saveArmedRef.current) {
        requestSave(true);
      }
    },
  });
  const exitArmedAt = useRef<number | null>(null);
  const selectedName =
    entries.concat(Object.values(childrenByUri).flat()).find((e) => e.uri === selectedUri)?.name ??
    tabs.find((t) => t.uri === selectedUri)?.name;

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

  useEffect(() => {
    void (async () => {
      const identity = await resumeFolder();
      const last = identity?.safTreeUri ?? files().restoreLastTree();
      if (last) {
        if (!identity) {
          await publishFolder(last).catch(() => {});
        }
        setWorkspaceUri(last);
        // Mount the shell first so SyncStatus can show progress (and Cancel) for the full sync.
        setBootDone(true);
        await syncWorkspace().catch(() => {}); // only 'no workspace'; sync failures surface in SyncStatus
        void startExtHost().catch(() => {});
        await refresh(last).catch((err) => {
          setError(formatFileError(err));
        });
        await restoreRef.current();
        return;
      }
      setBootDone(true);
    })();
  }, [refresh, setWorkspaceUri]);

  useEffect(() => {
    monaco.current?.font(fontSize);
  }, [fontSize]);

  useEffect(() => {
    setWrapOn(wrapStateFor(wrapSetting));
    if (!wrapSetting) {
      monaco.current?.wrap(wrapStateFor(undefined));
    }
  }, [wrapSetting]);

  useEffect(() => {
    const send = () => monaco.current?.options(monacoOptionsFor(layoutMode));
    send();
    return onConfigurationChange(send);
  }, [layoutMode]);

  const openFolder = async () => {
    try {
      const uri = await files().pickTree();
      await flushHotExit();
      editorTabs().reset();
      // The previous folder's file must not stay active (and savable) in the new one.
      setSelectedUri(null);
      setDirty(false);
      await publishFolder(uri);
      // The extension host is bound to the previous workspace's posixRoot.
      await stopExtHost().catch(() => {});
      setWorkspaceUri(uri);
      await syncWorkspace();
      void startExtHost().catch(() => {});
      await refresh(uri);
      await restoreSession();
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('CANCELLED')) {
        return;
      }
      setError(message);
    }
  };

  const restoreSession = async () => {
    const id = getWorkspaceIdentity()?.id;
    if (!id) {
      return;
    }
    const saved = await loadHotExit(id);
    const checked = Object.fromEntries(Object.entries(saved?.dirty ?? {}).filter(([uri]) => !isUserSettingsUri(uri)));
    const changed = saved ? await staleUris(checked) : [];
    const active = saved?.tabs.find((t) => t.uri === saved.activeUri);
    if (active) {
      setSelectedUri(active.uri);
    }
    editorTabs().restore(id, saved, changed);
    if (active) {
      void loadFile(active);
    }
  };

  restoreRef.current = restoreSession;

  const loadFile = async (entry: { uri: string; name: string }, line?: number) => {
    const outgoing = selectedUriRef.current;
    // A closed tab is discarded, not saved.
    if (outgoing && outgoing !== entry.uri && editorTabs().tabs.some((t) => t.uri === outgoing)) {
      autoSave.flush();
    }
    clearExtTabs();
    setDiffName(null); // the page drops its diff on the next load
    try {
      const buffered = editorTabs().dirty[entry.uri];
      const isSettings = isUserSettingsUri(entry.uri);
      const loaded = buffered ?? (isSettings ? { text: readUserSettings() } : await read(entry.uri));
      if (!buffered && !isSettings) {
        void baseStat(entry.uri).then((base) => editorTabs().setBase(entry.uri, base));
      }
      const nextLang = contributedLanguage(entry.name) ?? languageOf(entry.name);
      if (matchesCustomEditor(entry.name, customEditorPatterns())) {
        const wv = createWebview(entry.name, customEditorHtml(entry.uri));
        setActiveWebview(wv);
        setLang(nextLang);
        setSelectedUri(entry.uri);
        setDirty(false);
        setSidebarOpen((open) =>
          dismissSidebarAfterPick(orientation, open),
        );
        setQuickOpen(false);
        editorTabs().open(editorTab(entry));
        setError(null);
        return;
      }
      setActiveWebview(null);
      const lines = getBreakpoints(entry.uri);
      withEditor((m) => {
        m.load(loaded.text, nextLang, { uri: entry.uri, dirty: !!buffered });
        if (line && line > 0) {
          m.goto(line);
        }
        m.breakpoints(lines);
      });
      setLang(nextLang);
      setSelectedUri(entry.uri);
      setBreakLines(lines);
      setDirty(!!buffered);
      setSidebarOpen((open) =>
        dismissSidebarAfterPick(orientation, open),
      );
      setQuickOpen(false);
      editorTabs().open(editorTab(entry));
      setError(null);
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  // A write from the Settings page or a save changes the file under a clean settings.json tab.
  useEffect(() =>
    onConfigurationChange(() => {
      const uri = userSettingsUri();
      if (uri && selectedUri === uri && !editorTabs().dirty[uri]) {
        void loadFile({ uri, name: 'settings.json' });
      }
    }),
  );

  const closeDiff = () => {
    setDiffName(null);
    monaco.current?.closeDiff();
  };

  const openDiff = async (change: ScmChangeDTO) => {
    clearExtTabs();
    try {
      const d = await scmDiff(change);
      const name = nameOf(change);
      setActiveWebview(null);
      withEditor((m) => m.diff(d.original, d.modified, contributedLanguage(name) ?? languageOf(name)));
      setDiffName(`${name} (Diff)`);
      setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
      setError(null);
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  // Switching keeps the dirty buffer: the WebView flushes its bufferText before loading the next file.
  const onOpenFile = (entry: FileEntryDTO) => void loadFile(entry);

  /** `focus`: the tab to show when the active one is among the closed (Close Others keeps it in view). */
  const closeTabs = (uris: string[], focus?: string) => {
    const selectedClosed = !!selectedUri && uris.includes(selectedUri);
    if (activeWebview && selectedClosed) {
      disposeWebview(activeWebview.id);
      setActiveWebview(null);
    }
    const next = tabs.filter((t) => !uris.includes(t.uri));
    if (selectedClosed) {
      autoSave.cancel();
    }
    uris.forEach((uri) => editorTabs().close(uri));
    if (!selectedUri || !selectedClosed) {
      return;
    }
    const fallback = next.find((t) => t.uri === focus) ?? next[next.length - 1];
    if (fallback) {
      void loadFile(fallback);
      return;
    }
    setSelectedUri(null);
    setLang('plaintext');
    setDirty(false);
  };
  const closeTab = (uri: string) => closeTabs([uri]);

  // One confirm lists every tab with unsaved edits; Keep Open tabs stay.
  const closeMany = (uri: string, mode: CloseMode) => {
    const uris = tabsToClose(tabs, pinned, uri, mode);
    const dirtyNames = dirtyNamesAmong(tabs, uris, (u) => (u === selectedUri ? dirty : !!dirtyBuffers[u]));
    closeAfterConfirm(
      uris,
      dirtyNames,
      () => closeTabs(uris, uri),
      (message, onDiscard) =>
        Alert.alert('Discard changes?', message, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: onDiscard },
        ]),
    );
  };

  const revealTab = async (uri: string) => {
    const identity = getWorkspaceIdentity();
    let rel: string | null = null;
    try {
      rel = identity ? relativeToWorkspace(identity, uri) : null;
    } catch {
      rel = null;
    }
    if (!rel) {
      setStatus('Not in the workspace');
      return;
    }
    try {
      const { dirs, target } = await revealAncestors(entries, rel.split('/'), list);
      setChildrenByUri((prev) => ({ ...prev, ...Object.fromEntries(dirs.map((d) => [d.uri, d.kids])) }));
      dirs.forEach((d) => setExpanded(d.uri, true));
      setActiveActivity('explorer');
      setSidebarOpen(true);
      setRevealUri(target?.uri ?? null);
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  const onOpenDir = async (entry: FileEntryDTO) => {
    setSelectedDirUri(entry.uri);
    if (expanded[entry.uri]) {
      setExpanded(entry.uri, false);
      return;
    }
    try {
      const kids = await list(entry.uri);
      setChildrenByUri((prev) => ({ ...prev, [entry.uri]: kids }));
      setExpanded(entry.uri, true);
      setError(null);
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  /** True when a save was started (its result comes to onText). */
  const onSave = () => {
    if (selectedUri && stale[selectedUri]) {
      setStatus('Changed on disk: pick "Keep my edits" or "Reload from disk" first');
      return false;
    }
    if (selectedUri && isUntitled(selectedUri)) {
      setNameKind('new');
      setNameValue('untitled.txt');
      return false;
    }
    if (!dirty) {
      return false;
    }
    requestSave(false);
    return true;
  };
  onSaveRef.current = onSave;

  const onText = async (text: string, ack: SaveAck) => {
    const ok = await saveBuffer(text, ack);
    const waiter = saveWaiter.current;
    saveWaiter.current = null;
    waiter?.(ok);
  };

  /** True when the file was written without a sync conflict. */
  const saveBuffer = async (text: string, ack: SaveAck): Promise<boolean> => {
    setSaveArmed(false);
    const silent = silentSave.current;
    silentSave.current = false;
    // The reply names the buffer it saved: a tab switch may have moved selectedUri on already.
    // Autosave never guesses the file, and never writes one whose tab was closed meanwhile.
    const uri = silent ? ack.uri : (ack.uri ?? selectedUri);
    if (!uri || (silent && !editorTabs().tabs.some((t) => t.uri === uri))) {
      return false;
    }
    // A bufferText newer than this (typed during the save) keeps the tab dirty.
    const before = editorTabs().dirty[uri];
    const runNext = runAfterSave.current === uri;
    runAfterSave.current = null;
    let saved = false;
    try {
      const result = await saveActive({ uri, text });
      if ('untitled' in result && result.untitled) {
        setNameKind('new');
        setNameValue('untitled.txt');
        return false;
      }
      if ('conflict' in result && result.conflict) {
        // The SAF copy was kept and the user's text went to the conflict file (SyncConflictToast
        // reports it): show what is on disk now so the next save cannot overwrite the kept copy.
        // Typed since a silent save started: reloading would drop it, so it stays as a stale buffer.
        const typed = editorTabs().dirty[uri];
        if (silent && typed && typed.text !== text) {
          editorTabs().markStale(uri);
        } else {
          editorTabs().saved(uri);
          monaco.current?.saved(ack);
          const tab = editorTabs().tabs.find((t) => t.uri === uri);
          if (tab && selectedUriRef.current === uri) {
            void loadFile(tab);
          }
        }
      } else {
        editorTabs().saveDone(uri, text, before, await baseStat(uri));
        monaco.current?.saved(ack);
        publishSaved(uri);
        if (!silent) {
          setStatus('Saved');
        }
        if (runNext) {
          void onRunActive(uri);
        }
        saved = true;
      }
      if (!(silent && saved)) {
        if (workspaceUri) {
          await refresh(workspaceUri);
        }
        void refreshScm();
      }
    } catch (err) {
      setError(formatFileError(err));
    }
    return saved;
  };

  const confirmIfDirty = (action: () => void, isDirty = dirty) => {
    if (!isDirty) {
      action();
      return;
    }
    Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: action },
    ]);
  };

  const onKeepEdits = async (uri: string) => {
    setStatus('');
    editorTabs().keepEdits(uri, await baseStat(uri));
  };

  const onReloadFromDisk = (uri: string) => {
    setStatus('');
    const tab = tabs.find((t) => t.uri === uri);
    editorTabs().saved(uri);
    if (tab) {
      void loadFile(tab);
    }
  };

  const onNewUntitled = () => {
    const buf = openUntitled();
    setDiffName(null); // the page drops its diff on the next load
    withEditor((m) => m.load('', languageOf(buf.name), { uri: buf.uri, dirty: false }));
    setSelectedUri(buf.uri);
    setLang(languageOf(buf.name));
    editorTabs().open({ uri: buf.uri, name: buf.name });
    setDirty(false);
  };

  const closeFolder = () => {
    confirmIfDirty(() => {
      const id = editorTabs().sessionId;
      editorTabs().reset();
      if (id) {
        scheduleHotExit(id, { tabs: [], activeUri: null, dirty: {} }, true);
      }
      if (workspaceUri) {
        files().releaseTree(workspaceUri);
      }
      void stopExtHost().catch(() => {});
      void unpublishFolder();
      reset();
      setEntries([]);
      setChildrenByUri({});
      setSelectedDirUri(null);
      setLang('plaintext');
    }, dirty || Object.keys(dirtyBuffers).length > 0);
  };

  const runNamed = async () => {
    const name = nameValue.trim();
    const kind = nameKind;
    setNameKind(null);
    setNameValue('');
    if (!kind) {
      return;
    }
    if (kind === 'goto') {
      const line = Number(name);
      if (Number.isInteger(line) && line > 0) {
        monaco.current?.goto(line);
      }
      return;
    }
    const identity = getWorkspaceIdentity();
    const parent =
      selectedDirUri ?? (identity ? explorerRootUri(identity) : workspaceUri);
    if (!workspaceUri || !name) {
      return;
    }
    const revealParent = async (dir: string) => {
      const identityNow = getWorkspaceIdentity();
      const root = identityNow ? explorerRootUri(identityNow) : workspaceUri;
      if (!dir || dir === root) {
        await refresh(workspaceUri);
        return;
      }
      const kids = await list(dir);
      setChildrenByUri((prev) => ({...prev, [dir]: kids}));
      setExpanded(dir, true);
    };
    try {
      if (kind === 'file' && parent) {
        const created = await createNamed('file', parent, name);
        await Promise.all([revealParent(parent), loadFile(created)]);
      } else if (kind === 'folder' && parent) {
        await createNamed('folder', parent, name);
        await revealParent(parent);
      } else if (kind === 'new') {
        const created = await files().create(workspaceUri, workspaceUri, name);
        if (selectedUri && isUntitled(selectedUri)) {
          const old = selectedUri;
          setSelectedUri(created.uri);
          setLang(languageOf(name));
          editorTabs().rename(old, { uri: created.uri, name });
          monaco.current?.bufferUri(created.uri);
          requestSave(false);
        } else {
          await loadFile(created);
        }
        await refresh(workspaceUri);
      } else if (kind === 'rename' && selectedUri) {
        const next = await files().rename(workspaceUri, selectedUri, name);
        setSelectedUri(next);
        setLang(languageOf(name));
        editorTabs().rename(selectedUri, { uri: next, name });
        monaco.current?.bufferUri(next);
        await refresh(workspaceUri);
      } else if (kind === 'copy' && selectedUri) {
        await files().copy(workspaceUri, selectedUri, workspaceUri, name);
        await refresh(workspaceUri);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const deleteSelected = () => {
    if (!workspaceUri || !selectedUri) {
      return;
    }
    Alert.alert('Delete file?', selectedName ?? 'This file will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await files().remove(workspaceUri, selectedUri);
              autoSave.cancel();
              editorTabs().close(selectedUri);
              setSelectedUri(null);
              setLang('plaintext');
              setDirty(false);
              await refresh(workspaceUri);
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          })();
        },
      },
    ]);
  };

  const openQuickOpen = async () => {
    if (!workspaceUri) {
      return;
    }
    try {
      setQuickFiles(await files().walkFiles(workspaceUri, workspaceUri));
      setQuickQuery('');
      setQuickOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  /** `savedUri`: called from onText after the pre-run save of exactly that file. */
  const onRunActive = async (savedUri?: string) => {
    const uri = savedUri ?? selectedUriRef.current;
    // Same guard as onSave: saving a stale buffer would overwrite the external edit.
    if (!savedUri && uri && editorTabs().stale[uri]) {
      setStatus('Changed on disk: pick "Keep my edits" or "Reload from disk" first');
      return;
    }
    // Run what the editor shows: save the dirty buffer (POSIX, then SAF) and run from onText.
    if (!savedUri && uri && useWorkspaceStore.getState().dirty && !isUntitled(uri)) {
      runAfterSave.current = uri;
      requestSave(false);
      return;
    }
    const session = await runActive(uri ?? undefined);
    if (!session) {
      setPanelOpen(true);
      setPanelTab('terminal');
      setStatus(runFailureMessage());
      return;
    }
    terminal.attach(session);
    setPanelOpen(true);
    setPanelTab('terminal');
    terminal.resize();
  };

  const closePalette = () => {
    setPaletteOpen(false);
    setPaletteQuery('');
  };
  const closeQuickOpen = () => {
    setQuickOpen(false);
    setQuickQuery('');
  };

  const commands = useWorkbenchCommands({
    monaco,
    lineRef,
    colRef,
    selectedUriRef,
    line,
    wrapOn,
    setWrapOn,
    panelOpen,
    panelTab,
    setPanelOpen,
    setPanelTab,
    terminal,
    feeds,
    setStatus,
    setError,
    setActiveActivity,
    setSidebarOpen,
    setNameKind,
    setNameValue,
    setDiffName,
    setPaletteOpen,
    setPaletteQuery,
    setDeviceCheckOpen,
    onSave,
    onNewUntitled,
    openQuickOpen,
    closeFolder,
    // Close Editor closes the active tab, so its dirty flag decides the prompt, as the tab's X does.
    closeTab: (uri: string) => confirmIfDirty(() => closeTab(uri)),
    loadFile,
    onRunActive,
    bumpFont,
    openSettings: settings.openSettings,
  });

  const overlayOpen =
    paletteOpen || quickOpen || menuOpen || statusItemsOpen || !!nameKind || settings.settingsOpen || settings.licensesOpen || commands.overlayOpen;
  // A Modal consumes its own Back without reaching this handler: the next exit needs a fresh toast.
  useEffect(() => {
    if (overlayOpen) {
      exitArmedAt.current = null;
    }
  }, [overlayOpen]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Overlays are Modals: Android routes Back to their onRequestClose. The drawer is a plain view,
      // and a code-mode sidebar sits beside the editor, so it is not a layer.
      const target = backTarget({
        overlay: overlayOpen,
        drawer: sidebarOpen && orientation === 'portrait',
        diff: diffName !== null,
        panel: panelOpen,
      });
      if (target !== 'background') {
        exitArmedAt.current = null;
      }
      switch (target) {
        case 'drawer':
          setSidebarOpen(false);
          break;
        case 'diff':
          closeDiff();
          break;
        case 'panel':
          setPanelOpen(false);
          break;
        case 'background':
          if (isSecondBack(exitArmedAt.current, Date.now(), STATUS_TOAST_MS)) {
            exitArmedAt.current = null;
            autoSave.flush();
            // Buffers are already in hot exit; never finish the activity.
            void flushHotExit();
            moveTaskToBack();
          } else {
            exitArmedAt.current = Date.now();
            setStatus('Swipe back again to exit');
          }
          break;
      }
      return true;
    });
    return () => sub.remove();
  }, [overlayOpen, sidebarOpen, orientation, panelOpen, diffName, autoSave, setStatus]);

  useEffect(() => watchEditorTabs(), []);
  useEffect(() => publishEditor({ uri: activeTextUri }, true), [activeTextUri]);
  useEffect(() => {
    if (activeTextUri) {
      publishDirty(activeTextUri, dirty);
    }
  }, [activeTextUri, dirty]);
  useEffect(() => {
    // After a tab load the page may not exist yet (welcome view); work waits for it, behind the load.
    const afterEditorReady = (fn: (m: MonacoHandle) => void) => {
      const queued = pendingEditor.current;
      if (monaco.current) {
        fn(monaco.current);
      } else {
        pendingEditor.current = (m) => {
          queued?.(m);
          fn(m);
        };
      }
    };
    setEditorBridge({
      activeTextUri: () => activeTextRef.current,
      applyEdits: (edits) => monaco.current?.applyEdits(edits),
      select: (range, reveal) => afterEditorReady((m) => m.setSelection(range, reveal)),
      saveActive: () =>
        new Promise<boolean>((resolve) => {
          if (!useWorkspaceStore.getState().dirty) {
            resolve(true);
          } else if (onSaveRef.current()) {
            saveWaiter.current = resolve;
          } else {
            resolve(false);
          }
        }),
    });
    return () => setEditorBridge(null);
  }, []);

  const runCommand = (id: string) => {
    closePalette();
    void executeCommand(id);
  };

  const tokens = chromeTokens(settings.themeId);
  const shared = useShared();

  if (!bootDone) {
    return <View style={[styles.root, {backgroundColor: tokens.bg}]} />;
  }

  if (!workspaceUri) {
    return (
      <View style={[styles.root, {backgroundColor: tokens.bg}]}>
        {error ? <Text style={shared.err}>{error}</Text> : null}
        <EmptyWorkspace
          onCreateFolder={() => void openFolder()}
          onOpenFolder={() => void openFolder()}
        />
      </View>
    );
  }

  const layout = toLayoutDTO({
    width,
    height,
    sidebarOpen,
    panelOpen,
    panelHeight: DEFAULT_PANEL_HEIGHT,
    activeActivity,
    mode: layoutMode,
  });
  const landscape = layout.orientation === 'landscape';

  const activityPart = (
    <ActivityBar
      landscape={landscape}
      active={activeActivity}
      sidebarOpen={sidebarOpen}
      panelOpen={panelOpen}
      scmCount={scm.changes.length}
      tokens={tokens}
      onActivity={(id) => {
        if (id === activeActivity && sidebarOpen) {
          setSidebarOpen(false);
          return;
        }
        setActiveActivity(id);
        setSidebarOpen(true);
      }}
      onTogglePanel={() => setPanelOpen((open) => !open)}
    />
  );

  const sidebarInner = (
    <SidebarPane
      tokens={tokens}
      landscape={landscape}
      sidebarOpen={layout.sidebarOpen}
      activeActivity={activeActivity}
      workspaceName={getWorkspaceIdentity()?.folders[0]?.name}
      entries={entries}
      expanded={expanded}
      childrenByUri={childrenByUri}
      scm={scm}
      search={{
        ...search,
        onOpenHit: (hit) => void loadFile({uri: hit.uri, name: hit.name}, hit.line),
      }}
      debugStopped={debugStopped}
      breakLines={breakLines}
      revealUri={revealUri}
      onRevealed={() => setRevealUri(null)}
      onNew={(kind) => {
        setNameKind(kind);
        setNameValue('');
      }}
      onRefresh={() => void reloadTree()}
      onCollapse={() => collapseExpanded()}
      onClose={() => setSidebarOpen(false)}
      onOpenFile={onOpenFile}
      onOpenDir={(entry) => void onOpenDir(entry)}
      onOpenDiff={(change) => void openDiff(change)}
      onOpenView={(view) => {
        setExtPanelHandle(null);
        openViews.open(view);
        setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
      }}
      onShowExtensions={() => setActiveActivity('extensions')}
      onStatus={setStatus}
    />
  );

  const mainColumn = (
    <View style={styles.mainCol}>
      <View style={styles.mainCol}>
        <TitleBar
          tokens={tokens}
          workspaceName={getWorkspaceIdentity()?.folders[0]?.name}
          openFile={selectedUri && selectedName ? { name: selectedName, dirty } : null}
          debugStopped={!!debugStopped}
          onFiles={() => {
            const next = openExplorer(layout);
            setActiveActivity(next.activeActivity);
            setSidebarOpen(next.sidebarOpen);
          }}
          onPalette={() => {
            setPaletteQuery('');
            setPaletteOpen(true);
          }}
          onRun={() => void onRunActive()}
          onStartDebugging={() => void executeCommand('workbench.action.debug.start')}
          onRunAndDebug={() => {
            setActiveActivity('debug');
            setSidebarOpen(true);
          }}
          onContinueDebug={() => continueDebug()}
          onStopDebug={() => stopDebug()}
          onTerminal={() => {
            const next = toggleTerminalPanel(panelOpen, panelTab);
            setPanelOpen(next.open);
            setPanelTab(next.tab);
          }}
          onMenu={() => setMenuOpen(true)}
        />
        <EditorArea
          tokens={tokens}
          monacoRef={monaco}
          tabs={tabs}
          diffName={diffName}
          webviewPanels={webviewPanels}
          extPanelHandle={extPanelHandle}
          openViews={openViews.views}
          activeViewId={openViews.activeId}
          selectedUri={selectedUri}
          dirty={dirty}
          dirtyBuffers={dirtyBuffers}
          stale={stale}
          pinned={pinned}
          error={error}
          toasts={toasts}
          onDismissToast={dismissToast}
          activeWebview={activeWebview}
          saveArmed={saveArmed}
          onCloseDiff={closeDiff}
          onSelectPanel={setExtPanelHandle}
          onSelectView={(viewType) => {
            setExtPanelHandle(null);
            openViews.select(viewType);
          }}
          onCloseView={openViews.close}
          onOpenTab={(tab) => onOpenFile({ ...tab, type: 'file' })}
          onCloseTab={(uri, isDirty) => confirmIfDirty(() => closeTab(uri), isDirty)}
          onCloseOthers={(uri) => closeMany(uri, 'others')}
          onCloseToRight={(uri) => closeMany(uri, 'right')}
          onTogglePin={(uri) => editorTabs().togglePin(uri)}
          onCopyPath={(uri) => setStatus(copyTabPath(uri, getWorkspaceIdentity(), relativeToWorkspace, clipboard))}
          onRevealTab={(uri) => void revealTab(uri)}
          onKeepEdits={(uri) => void onKeepEdits(uri)}
          onReloadFromDisk={onReloadFromDisk}
          onWelcomeOpenFile={() => {
            setActiveActivity('explorer');
            setSidebarOpen(true);
          }}
          onQuickOpen={() => void openQuickOpen()}
          onNewFile={onNewUntitled}
          onDirty={setDirty}
          onText={(text, ack) => void onText(text, ack)}
          onBufferText={(uri, text, versionId) => {
            if (uri === activeTextRef.current) {
              autoSave.touch();
            }
            editorTabs().setText(uri, text);
            syncExtHostDocument(toFileUri(uri), text, versionId);
          }}
          onCursor={(nextLine, nextCol) => {
            setLine(nextLine);
            setCol(nextCol);
          }}
          onSelection={(selection, visibleRange) =>
            publishEditor({ uri: activeTextRef.current, selection, visibleRange })
          }
          onToggleBreakpoint={commands.onToggleBreakpoint}
          onFocusChange={(focused) => {
            setEditorFocused(focused);
            if (!focused && autoSaveMode() === 'onFocusChange') {
              autoSave.flush();
            }
          }}
          onReady={() => {
            monaco.current?.wrap(wrapOn);
            monaco.current?.font(fontSize);
            monaco.current?.options(monacoOptionsFor(layoutMode));
            const pending = pendingEditor.current;
            pendingEditor.current = null;
            if (pending && monaco.current) {
              pending(monaco.current);
            }
          }}
          onOpenConflict={(entry) => void loadFile(entry)}
        />
        {layout.panelOpen ? (
          <PanelHandle
            panHandlers={panelResponder.panHandlers}
            height={panelHeight}
            usableHeight={usableHeight}
            onStep={(direction) => setPanelPx(stepPanelHeight(panelHeight, usableHeight, direction))}
          />
        ) : null}
        <PanelArea
          tokens={tokens}
          panelOpen={layout.panelOpen}
          panelHeight={panelHeight}
          // The portrait drawer covers the panel: the terminal must give up the keyboard under it.
          hostOpen={layout.panelOpen && (landscape || !layout.sidebarOpen)}
          activeTab={panelTab}
          onSelectTab={setPanelTab}
          onClose={() => setPanelOpen(false)}
          {...terminal.panelProps}
          {...feeds.panelProps}
        />
        <StatusBar
          tokens={tokens}
          hasFile={!!selectedUri}
          line={line}
          col={col}
          dirty={dirty}
          wrapOn={wrapOn}
          fontSize={fontSize}
          lang={lang}
          branch={scm.branch}
          onCommand={(id) => void executeCommand(id)}
        />
        {landscape ? null : <EdgeSwipe enabled={!layout.sidebarOpen} panelExtent={layout.panelOpen ? panelHeight + 14 : 0} onOpen={() => setSidebarOpen(true)} />}
        {landscape ? null : (
          <Drawer open={layout.sidebarOpen} onClose={() => setSidebarOpen(false)}>
            {sidebarInner}
          </Drawer>
        )}
      </View>
      {landscape ? null : activityPart}
    </View>
  );

  return (
    <View
      style={[styles.root, {backgroundColor: tokens.bg}]}
      focusable
      onKeyDown={onHardwareKey}
    >
      {landscape ? (
        <View style={styles.landscapeRow}>
          {activityPart}
          {sidebarInner}
          {mainColumn}
        </View>
      ) : (
        mainColumn
      )}
      {(terminal.termFocused || terminal.termNativeId) && layout.panelOpen && panelTab === 'terminal' ? (
        <ExtraKeys
          mode="terminal"
          keyboardHeight={keyboard}
          focused
          ctrlActive={terminal.ctrlArmed}
          onKey={terminal.onExtraKey}
        />
      ) : (
        <ExtraKeys
          mode="editor"
          keyboardHeight={keyboard}
          focused={editorFocused && !!selectedUri && !activeWebview}
          onKey={(key) => monaco.current?.key(key)}
        />
      )}

      <WorkbenchMenu
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        onSave={() => void executeCommand(SAVE_FILE_COMMAND_ID)}
        onNewFile={() => onNewUntitled()}
        onRename={() => {
          setNameKind('rename');
          setNameValue(selectedName ?? '');
        }}
        onCopy={() => {
          setNameKind('copy');
          setNameValue(selectedName ? `copy-${selectedName}` : 'copy.txt');
        }}
        onDelete={() => deleteSelected()}
        onFind={() => monaco.current?.find()}
        onReplace={() => monaco.current?.replace()}
        onSearchInFiles={() => {
          void executeCommand('workbench.action.findInFiles');
        }}
        onGoToFile={() => void openQuickOpen()}
        onSettings={() => settings.openSettings()}
        onStatusItems={() => setStatusItemsOpen(true)}
        onGoToLine={() => {
          setNameKind('goto');
          setNameValue(String(line));
        }}
        onCloseFolder={() => closeFolder()}
      />

      <Palette
        visible={paletteOpen}
        query={paletteQuery}
        onQuery={setPaletteQuery}
        onClose={closePalette}
        onRun={runCommand}
      />
      <QuickInput />
      <ExtensionProgress />
      <ExtensionRequests />

      <QuickOpenDialog
        visible={quickOpen}
        query={quickQuery}
        onQuery={setQuickQuery}
        files={quickFiles}
        onClose={closeQuickOpen}
        onOpenFile={onOpenFile}
      />
      <NameDialog
        kind={nameKind}
        value={nameValue}
        onValue={setNameValue}
        onClose={() => setNameKind(null)}
        onOk={() => void runNamed()}
      />

      <DeviceCheck
        forceOpen={deviceCheckOpen}
        onClose={() => {
          setDeviceCheckOpen(false);
          setLaunchCardsDone(true);
        }}
      />
      <UpdateDialog autoReady={launchCardsDone} />
      <SettingsView {...settings.settingsProps} />
      <LicensesDialog {...settings.licensesProps} />
      <StatusItemsDialog visible={statusItemsOpen} onClose={() => setStatusItemsOpen(false)} />
      <VsixDialog {...commands.vsixProps} />
      <TaskDialog {...commands.taskProps} />
      <SymbolDialog {...commands.symbolProps} />
      <CodeActionsDialog {...commands.codeActionProps} />

      <HoverOverlay {...commands.hoverProps} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  landscapeRow: { flex: 1, flexDirection: 'row' },
  mainCol: { flex: 1, minWidth: 0 },
});
