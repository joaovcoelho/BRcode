/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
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
import { EDITOR_MENU_COMMANDS, executeCommand, listCommands } from '../host/commands';
import { SHOW_PALETTE_COMMAND_ID } from '../host/workbench';
import { list, mkdir, read, resolveOpenUri, type FileEntryDTO } from '../host/files';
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
import { closeExtDiff, type ExtDiff } from '../host/extDiffs';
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
  copyTree,
  formatFileError,
  freeName,
  listExplorerRoot,
} from './explorer';
import { isInside, movedUri } from './shell/treeDrag';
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
  EXTRA_KEYS_HEIGHT,
} from './layout';
import { getConfiguration, isUserSettingsUri, onConfigurationChange, readUserSettings, userSettingsUri } from '../host/configuration';
import { monacoOptionsFor, wordWrapSetting, wrapStateFor } from './layout/monacoOptions';
import { useLayoutMode } from './layout/policy';
import { Drawer } from './overlays/Drawer';
import { EdgeSwipe } from './overlays/EdgeSwipe';
import { Palette } from './overlays/Palette';
import { useExtensionFocus } from '../services/extensionFocus';
import { ExtensionProgress, ExtensionRequests, QuickInput } from './overlays/QuickInput';
import type { MonacoHandle } from './MonacoEditor';
import { nameOf } from './ScmView';
import { useBarVisible } from './keyboard/controller';
import { ExtraKeysBar } from './keyboard/ExtraKeysBar';
import { CustomizeKeys } from './keyboard/CustomizeKeys';
import { MoreSheet } from './keyboard/MoreSheet';
import { HintLayer } from './overlays/HintLayer';
import { groupUris, isSplit, useEditorTabs, useHotExit, type GroupId, type Tab } from './useEditorTabs';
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
import { agentWaiting, useAgentExtensionIds, useAgentGroups, useSessionStatus } from './AgentPane';
import { agentSessions, closeSession, type AgentSession } from './agentSessions';
import { AgentsBar, AgentsEmpty, AgentsStarting, BackToAgents } from './AgentsWindow';
import { agentsBack, currentSession, enterAgents, leaveAgents, openedFile, type AgentsMode } from './agentsMode';
import { useStartSession } from './useStartSession';
import { disposeExtWebviewPanel, listOpenViewWebviews } from '../host/extWebviews';
import { useSessionSignals } from './shell/useSessionSignals';
import { useExtensionDiffs } from './shell/useExtensionDiffs';
import { useSessionLifecycle } from './shell/useSessionLifecycle';
import { usePanels } from '../services/panels';
import { useOpenViews } from './shell/useOpenViews';
import { StatusBar } from './shell/StatusBar';
import { StatusItemsDialog } from './shell/StatusItemsDialog';
import { useShared } from './shell/styles';
import { closeAfterConfirm, copyTabPath, revealAncestors } from './shell/tabActions';
import type { MenuItem } from './shell/DropTray';
import { dirtyNamesAmong, tabsToClose, type CloseMode } from './shell/tabMenu';
import { TitleBar } from './shell/TitleBar';
import { useTrayAnchor } from './shell/DropTray';
import { WorkbenchMenu, type MenuCommands } from './shell/WorkbenchMenu';
import { useKeybindings } from './shell/useKeybindings';
import { changedOnDisk, isInternalPath, autoSaveMode, silentReplyMatches, useAutoSave } from './shell/useAutoSave';
import { STATUS_TOAST_MS, useToasts } from './shell/useToasts';
import { useSettings } from './shell/useSettings';
import { SettingsView } from './SettingsView';
import { useWorkbenchFeeds } from './shell/useWorkbenchFeeds';
import { useTerminal } from './shell/useTerminal';
import { useWorkbenchCommands } from './shell/useWorkbenchCommands';
import { useWorkspaceSearch } from './shell/useWorkspaceSearch';

// As VS Code's phone and tablet layouts of its Agents Window split.
const AGENTS_DOCK_MIN_WIDTH = 640;
const AGENTS_DOCK_WIDTH = 300;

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
  // With the keyboard up clampPanelHeight already reserves the bar.
  const barRoom = useBarVisible() && !keyboard ? EXTRA_KEYS_HEIGHT : 0;
  // ponytail: dragged height lives in state only; persist it in user settings if people ask.
  const [panelPx, setPanelPx] = useState<number | null>(null);
  const panelHeight = clampPanelHeight(
    panelPx ?? Math.round(usableHeight * DEFAULT_PANEL_FRACTION),
    usableHeight - barRoom,
    keyboard,
  );
  const menuTray = useTrayAnchor();
  const menuOpen = !!menuTray.anchor;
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
  const splitOn = useEditorTabs(isSplit);
  const second = useEditorTabs((s) => s.second);
  const moved = useEditorTabs((s) => s.moved);
  const groupActive = useEditorTabs((s) => s.active);
  const splitFraction = useEditorTabs((s) => s.fraction);
  // Split editor: selectedUri, dirty and the published editor follow the focused group.
  const [focusedGroup, setFocusedGroup] = useState<GroupId>(0);
  const focusedGroupRef = useRef<GroupId>(0);
  const dirtyGroups = useRef<[boolean, boolean]>([false, false]);
  const splitSent = useRef(false);
  const focusGroup = (group: GroupId) => {
    focusedGroupRef.current = group;
    setFocusedGroup(group);
  };
  const group0Tabs = tabs.filter((t) => !moved[t.uri]);
  const group1Tabs = second.flatMap((uri) => tabs.filter((t) => t.uri === uri));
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
  // Explorer Cut/Copy: the file Paste copies (and, for Cut, removes from its folder).
  const [explorerClip, setExplorerClip] = useState<{ entry: FileEntryDTO; cut: boolean } | null>(null);
  // A rename started from an Explorer row; null renames the open file.
  const renameTarget = useRef<FileEntryDTO | null>(null);
  const settings = useSettings(monaco, () => {
    const uri = userSettingsUri();
    if (uri) {
      void loadFile({ uri, name: 'settings.json' });
    }
  });
  const {fontSize, bumpFont} = settings;
  const [moreOpen, setMoreOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const openLayoutSetting = () => {
    const uri = userSettingsUri();
    if (uri) {
      const lines = (editorTabs().dirty[uri]?.text ?? readUserSettings()).split('\n');
      // An unset key has no line (0): the file opens at the top.
      void loadFile({ uri, name: 'settings.json' }, lines.findIndex((l) => l.includes('"brcode.extraKeys.layout"')) + 1);
    }
  };
  const [deviceCheckOpen, setDeviceCheckOpen] = useState(false);
  const [launchCardsDone, setLaunchCardsDone] = useState(() => !deviceCheckWillAutoOpen());
  useEffect(() => {
    void checkForUpdates({manual: false});
  }, []);
  // The comparison over the buffer editor: a transient "<file> (Diff)" tab that Back closes, or (with an id) an extension's.
  const [diff, setDiff] = useState<{ name: string; id?: string; show: (m: MonacoHandle) => void } | null>(null);
  const diffRef = useRef(diff);
  diffRef.current = diff;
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
  const agentIds = useAgentExtensionIds();
  const waitingRequests = usePanels((s) => s.waiting);
  const clearExtTabs = () => {
    setExtPanelHandle(null);
    selectOpenView(null);
    setAgentsMode(openedFile);
  };
  // The Agents Window: a mode of this screen, so the mounted sessions stay as they are.
  const [agentsMode, setAgentsMode] = useState<AgentsMode>('closed');
  const agentGroups = useAgentGroups(agentIds);
  const sessions = agentSessions(agentIds, openViews.views, webviewPanels, listOpenViewWebviews());
  const callingSessions = useSessionSignals(sessions, openViews.activeId, openViews.activeId ? null : extPanelHandle);
  const lastSeen = useRef<string | undefined>(undefined);
  const session = currentSession(sessions, openViews.activeId, extPanelHandle, lastSeen.current);
  if (openViews.activeId || extPanelHandle) {
    lastSeen.current = session?.key;
  }
  const { requestClose, question: closeQuestion } = useSessionStatus((gone) => closeSession(gone, openViews.close));
  const closeTabSession = (key: string, close: () => void) => {
    const closing = sessions.find((s) => s.key === key);
    if (closing) {
      requestClose(closing, agentGroups);
    } else {
      close();
    }
  };
  const inAgents = agentsMode === 'session';
  const showSession = (next: AgentSession) => {
    setExtPanelHandle(next.kind === 'panel' ? next.id : null);
    selectOpenView(next.kind === 'view' ? next.id : null);
  };
  const sessionStart = useStartSession(
    (view) => {
      setExtPanelHandle(null);
      openViews.open(view);
    },
    (handle) => setExtPanelHandle(handle),
  );
  const failedStart = sessionStart.starting?.failed ? sessionStart.starting.group.name : null;
  useEffect(() => {
    if (failedStart) {
      setStatus(`Could not start a ${failedStart} session`);
    }
  }, [failedStart, setStatus]);
  // In the window a session is always in front: the one opened last when the active one closed.
  useEffect(() => {
    if (inAgents && session) {
      showSession(session);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the session, not the setters
  }, [inAgents, session?.key]);
  // A panel that takes focus (new, or picked) leaves no view tab active.
  useEffect(() => {
    if (extPanelHandle) {
      selectOpenView(null);
    }
  }, [extPanelHandle, selectOpenView]);
  const sessionViews = sessions.filter((s) => s.kind === 'view').map((s) => s.id);
  useSessionLifecycle(webviewPanels, openViews.activeId ? null : extPanelHandle, sessionViews, openViews.close, setStatus);
  const editorCovered = !!activeWebview || !!extPanelHandle || !!openViews.activeId;
  const extDiffId = diff?.id && !editorCovered ? diff.id : undefined;
  const diffName = diff && (!diff.id || extDiffId) ? diff.name : null;
  // The tab Monaco shows; the extension host sees no editor for the welcome page, a webview or a source control diff.
  const activeTextUri = selectedUri && !editorCovered && !diffName ? selectedUri : null;
  const activeTextRef = useRef(activeTextUri);
  activeTextRef.current = activeTextUri;
  const extDiffRef = useRef(extDiffId);
  extDiffRef.current = extDiffId;
  const saveWaiter = useRef<((ok: boolean) => void) | null>(null);
  const onSaveRef = useRef<(group: GroupId) => boolean>(() => false);
  const silentSave = useRef(false);
  const silentUri = useRef<string | null>(null);
  const saveArmedRef = useRef(saveArmed);
  saveArmedRef.current = saveArmed;
  /** Every save starts here, so a silent (autosave) flag cannot outlive its request. A silent save names its file and group. */
  const requestSave = (silent: boolean, group: GroupId = focusedGroupRef.current, uri: string | null = null) => {
    silentSave.current = silent;
    silentUri.current = silent ? uri : null;
    saveArmedRef.current = true;
    setSaveArmed(true);
    monaco.current?.requestSave(group);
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
      const group = focusedGroupRef.current;
      if (!uri) {
        return;
      }
      if (await changedOnDisk(uri, useEditorTabs.getState().dirty[uri], baseStat)) {
        useEditorTabs.getState().markStale(uri);
        return;
      }
      if (activeTextRef.current === uri && !saveArmedRef.current) {
        requestSave(true, group, uri);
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

  const loadFile = async (opened: { uri: string; name: string }, line?: number, groupArg?: GroupId) => {
    // Search, symbols, definitions and extensions name a mirrored file by its file:// uri; tabs, buffers and saves use the workspace uri when SAF has the file.
    const entry = { ...opened, uri: await resolveOpenUri(opened.uri, (uri) => editorTabs().tabs.some((t) => t.uri === uri)) };
    const group = groupArg ?? focusedGroupRef.current;
    // Going to a line in the shown file must not reload it: the live buffer holds unsaved text.
    if (line && line > 0 && group === focusedGroupRef.current && entry.uri === activeTextRef.current) {
      withEditor((m) => m.goto(line));
      setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
      setQuickOpen(false);
      return;
    }
    const outgoing = selectedUriRef.current;
    // A closed tab is discarded, not saved.
    if (outgoing && outgoing !== entry.uri && editorTabs().tabs.some((t) => t.uri === outgoing)) {
      autoSave.flush();
    }
    clearExtTabs();
    setDiff(null); // the page drops its diff on the next load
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
        editorTabs().open(editorTab(entry), group);
        setError(null);
        return;
      }
      setActiveWebview(null);
      const lines = getBreakpoints(entry.uri);
      setDiff(null); // one that opened during the read goes behind its tab
      withEditor((m) => {
        m.load(loaded.text, nextLang, { uri: entry.uri, dirty: !!buffered }, group);
        if (line && line > 0) {
          m.goto(line);
        }
        m.breakpoints(lines);
      });
      focusGroup(group);
      dirtyGroups.current[group] = !!buffered;
      setLang(nextLang);
      setSelectedUri(entry.uri);
      setBreakLines(lines);
      setDirty(!!buffered);
      setSidebarOpen((open) =>
        dismissSidebarAfterPick(orientation, open),
      );
      setQuickOpen(false);
      editorTabs().open(editorTab(entry), group);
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
    setDiff(null);
    monaco.current?.closeDiff();
  };

  // What an extension's comparison, or the Agents Window, covered: leaving goes back there. Neither is the file.
  const inFront = { panel: extPanelHandle, view: openViews.activeId };
  const underDiff = useRef(inFront);
  const underAgents = useRef(inFront);
  const showAgain = ({ panel, view }: typeof inFront) => {
    const openPanel = webviewPanels.some((p) => p.handle === panel) ? panel : null;
    setExtPanelHandle(openPanel);
    selectOpenView(!openPanel && openViews.views.some((v) => v.viewType === view) ? view : null);
  };
  const leaveWindow = () => {
    showAgain(underAgents.current);
    setAgentsMode(leaveAgents);
  };
  const showExtDiff = (next: ExtDiff) => {
    if (!extDiffId) {
      underDiff.current = inFront;
    }
    clearExtTabs();
    setActiveWebview(null);
    const name = next.uri.replace(/[?#].*$/, '').split('/').pop() ?? '';
    const show = (m: MonacoHandle) => m.diff(next.original, next.modified, contributedLanguage(name) ?? languageOf(name));
    withEditor(show);
    setDiff({ name: next.title, id: next.id, show });
    setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
    setError(null);
  };
  const leaveExtDiff = () => {
    closeDiff();
    if (!extDiffId) {
      return;
    }
    showAgain(underDiff.current);
    setAgentsMode((mode) => (mode === 'away' ? enterAgents() : mode));
  };
  const extDiffs = useExtensionDiffs({ held: diff?.id, onScreen: !!extDiffId, show: showExtDiff, leave: leaveExtDiff, notice: setStatus });

  const returnToAgents = () => {
    if (extDiffId) {
      leaveExtDiff();
    } else if (diff) {
      closeDiff();
    }
    setAgentsMode(enterAgents);
  };

  const openDiff = async (change: ScmChangeDTO) => {
    clearExtTabs();
    try {
      const d = await scmDiff(change);
      const name = nameOf(change);
      setActiveWebview(null);
      const show = (m: MonacoHandle) => m.diff(d.original, d.modified, contributedLanguage(name) ?? languageOf(name));
      withEditor(show);
      setDiff({ name: `${name} (Diff)`, show });
      setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
      setError(null);
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  // Switching keeps the dirty buffer: the WebView flushes its bufferText before loading the next file.
  const onOpenFile = (entry: FileEntryDTO) => void loadFile(entry);

  /** `focus`: the tab to show when the active one is among the closed (Close Others keeps it in view). */
  const closeTabs = (uris: string[], focus?: string, group: GroupId = focusedGroupRef.current) => {
    const state = editorTabs();
    const wasSplit = isSplit(state);
    // A tab also open in the other group only leaves this group; its buffer stays.
    const elsewhere = groupUris(state, group === 0 ? 1 : 0);
    const groupTabs = groupUris(state, group);
    // An unfocused group's tab is not what the shell shows: its webview, autosave and focus stay as they are.
    const unfocused = group !== focusedGroupRef.current;
    const active = unfocused ? state.active[group] : selectedUri;
    const selectedClosed = !!active && uris.includes(active);
    if (activeWebview && selectedClosed && !unfocused) {
      disposeWebview(activeWebview.id);
      setActiveWebview(null);
    }
    const next = tabs.filter((t) => groupTabs.includes(t.uri) && !uris.includes(t.uri));
    if (selectedClosed && !unfocused) {
      autoSave.cancel();
    }
    uris.forEach((uri) => (elsewhere.includes(uri) ? editorTabs().dropFromGroup(uri, group) : editorTabs().close(uri)));
    if (!active || !selectedClosed) {
      return;
    }
    const fallback = next.find((t) => t.uri === focus) ?? next[next.length - 1];
    if (fallback) {
      void (unfocused ? showInGroup(fallback, group) : loadFile(fallback, undefined, group));
      return;
    }
    // A split that lost its last tab in a group ends; the effect on it picks the surviving group's tab.
    if (wasSplit) {
      return;
    }
    setSelectedUri(null);
    setLang('plaintext');
    setDirty(false);
  };
  const closeTab = (uri: string, group?: GroupId) => closeTabs([uri], undefined, group);

  // One confirm lists every tab with unsaved edits; Keep Open tabs stay.
  const closeMany = (uri: string, mode: CloseMode, group: GroupId = focusedGroupRef.current) => {
    const inGroup = tabs.filter((t) => groupUris(editorTabs(), group).includes(t.uri));
    const uris = tabsToClose(inGroup, pinned, uri, mode);
    const elsewhere = groupUris(editorTabs(), group === 0 ? 1 : 0);
    const dirtyNames = dirtyNamesAmong(
      inGroup,
      uris.filter((u) => !elsewhere.includes(u)),
      (u) => (u === selectedUri ? dirty : !!dirtyBuffers[u]),
    );
    closeAfterConfirm(
      uris,
      dirtyNames,
      () => closeTabs(uris, uri, group),
      (message, onDiscard) =>
        Alert.alert('Discard changes?', message, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Discard', style: 'destructive', onPress: onDiscard },
        ]),
    );
  };

  /** Tells the page to show or hide its second editor, once per change. */
  const syncSplit = () => {
    const s = editorTabs();
    if (isSplit(s)) {
      monaco.current?.split(true, s.fraction);
      splitSent.current = true;
    } else if (splitSent.current) {
      monaco.current?.split(false, undefined, s.keep);
      splitSent.current = false;
      // The page kept group `keep`'s buffer in group 0: that group is the only one now.
      const kept = dirtyGroups.current[s.keep];
      dirtyGroups.current = [kept, false];
      focusGroup(0);
      const uri = s.active[0];
      if (uri && uri !== selectedUriRef.current) {
        selectedUriRef.current = uri;
        setSelectedUri(uri);
        const name = s.tabs.find((t) => t.uri === uri)?.name ?? '';
        setLang(contributedLanguage(name) ?? languageOf(name));
        setBreakLines(getBreakpoints(uri));
      }
      setDirty(kept);
    }
  };

  /** Fills a group without taking focus or changing the selection (the other group stays as it is). */
  const showInGroup = async (tab: Tab, group: GroupId) => {
    try {
      const buffered = editorTabs().dirty[tab.uri];
      const loaded = buffered ?? (isUserSettingsUri(tab.uri) ? { text: readUserSettings() } : await read(tab.uri));
      withEditor((m) =>
        m.load(loaded.text, contributedLanguage(tab.name) ?? languageOf(tab.name), { uri: tab.uri, dirty: !!buffered }, group, false),
      );
      editorTabs().open(tab, group);
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  /** Split Editor: the tab moves to a second group beside the first (a copy when it was the only tab), and takes focus. */
  const splitTab = async (uri: string) => {
    const tab = editorTabs().tabs.find((t) => t.uri === uri);
    if (!tab) {
      return;
    }
    const shown0 = focusedGroupRef.current === 0 ? selectedUriRef.current : editorTabs().active[0];
    editorTabs().moveToGroup(uri, 1);
    syncSplit();
    // Group 1 first: it joins the live buffer of group 0 before group 0 moves on.
    await loadFile(tab, undefined, 1);
    const next0 = editorTabs().active[0];
    const showing = editorTabs().tabs.find((t) => t.uri === next0);
    if (showing && next0 !== shown0) {
      await showInGroup(showing, 0);
    }
  };

  const closeGroupAt = (group: GroupId) => {
    autoSave.flush();
    editorTabs().closeGroup(group);
  };

  const onFocusGroup = (group: GroupId) => {
    if (group === focusedGroupRef.current) {
      return;
    }
    autoSave.flush();
    focusGroup(group);
    const uri = editorTabs().active[group];
    if (uri) {
      // Refs first: selection and buffer events of the new group arrive before the next render.
      selectedUriRef.current = uri;
      activeTextRef.current = uri;
      setSelectedUri(uri);
      const name = editorTabs().tabs.find((t) => t.uri === uri)?.name ?? '';
      setLang(contributedLanguage(name) ?? languageOf(name));
      setBreakLines(getBreakpoints(uri));
    }
    setDirty(dirtyGroups.current[group]);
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
  const saveGroup = (group: GroupId) => {
    const focusedNow = group === focusedGroupRef.current;
    const uri = focusedNow ? selectedUri : editorTabs().active[group];
    if (uri && stale[uri]) {
      setStatus('Changed on disk: pick "Keep my edits" or "Reload from disk" first');
      return false;
    }
    if (uri && isUntitled(uri)) {
      setNameKind('new');
      setNameValue('untitled.txt');
      return false;
    }
    if (!(focusedNow ? dirty : dirtyGroups.current[group])) {
      return false;
    }
    requestSave(false, group);
    return true;
  };
  const onSave = () => saveGroup(focusedGroupRef.current);
  onSaveRef.current = saveGroup;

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
    const expected = silentUri.current;
    silentSave.current = false;
    silentUri.current = null;
    if (silent && !silentReplyMatches(expected, ack.uri)) {
      return false;
    }
    if (!silent && !ack.uri && isSplit(editorTabs())) {
      setStatus('Nothing to save');
      return false;
    }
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
    setDiff(null); // the page drops its diff on the next load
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

  const transferring = useRef(false);

  /** A file or folder now lives at `to`: its tabs (and every tab inside a folder) and the open file follow. */
  const movedTo = (from: string, to: { uri: string; name: string }) => {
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
      monaco.current?.bufferUri(open);
    }
  };

  const deleteEntry = (entry: FileEntryDTO) => {
    if (!workspaceUri) {
      return;
    }
    const folder = entry.type === 'directory';
    Alert.alert(folder ? 'Delete folder?' : 'Delete file?', folder ? `${entry.name} and its contents will be removed.` : entry.name, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await files().remove(workspaceUri, entry.uri);
              for (const tab of editorTabs().tabs.filter((t) => isInside(t.uri, entry.uri))) {
                if (tab.uri === selectedUriRef.current) {
                  autoSave.cancel();
                }
                deleteEverywhere(tab.uri);
              }
              await reloadTree();
              setStatus(`Deleted ${entry.name}`);
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          })();
        },
      },
    ]);
  };

  /** Copies `entry` into `dir` under a free name (" copy" before the extension, like VS Code); `cut` moves it. */
  const transfer = async (entry: FileEntryDTO, dir: string, cut: boolean) => {
    if (!workspaceUri) {
      return;
    }
    if (entry.type === 'directory' && isInside(dir, entry.uri)) {
      setStatus(`Cannot put ${entry.name} inside itself`);
      return;
    }
    if (transferring.current) {
      setStatus('Wait for the current move or copy to finish');
      return;
    }
    transferring.current = true;
    let partial: string | null = null;
    try {
      const siblings = dir === explorerRoot ? entries : (childrenByUri[dir] ?? (await list(dir)));
      if (cut && siblings.some((e) => e.uri === entry.uri)) {
        return;
      }
      const name = freeName(entry.name, new Set(siblings.map((e) => e.name)));
      if (cut && selectedUriRef.current && isInside(selectedUriRef.current, entry.uri)) {
        // An autosave mid-copy would write to the original; the dirty buffer follows the tab instead.
        autoSave.cancel();
      }
      const copied = await copyTree(entry, dir, name, {
        list,
        mkdir: async (parent, folder) => {
          const made = await mkdir(parent, folder);
          partial ??= made.uri;
          return made;
        },
        copyFile: (uri, destDir, newName) => files().copy(workspaceUri, uri, destDir, newName),
      });
      partial = null;
      if (cut) {
        // The copy exists before the original goes, so a failed copy loses nothing.
        await files().remove(workspaceUri, entry.uri);
        movedTo(entry.uri, { uri: copied.uri, name });
      }
      setExpanded(dir, true);
      await reloadTree();
      setStatus(`${cut ? 'Moved' : 'Copied'} ${entry.name}${name === entry.name ? '' : ` as ${name}`}`);
    } catch (err) {
      if (partial) {
        // A folder copy that failed midway is removed, so no half copy is left behind.
        await files().remove(workspaceUri, partial).catch(() => undefined);
        await reloadTree();
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      transferring.current = false;
    }
  };

  const pasteInto = async (dir: string) => {
    if (explorerClip) {
      await transfer(explorerClip.entry, dir, explorerClip.cut);
      if (explorerClip.cut) {
        setExplorerClip(null);
      }
    }
  };

  const explorerRoot = (() => {
    const identity = getWorkspaceIdentity();
    return identity ? explorerRootUri(identity) : (workspaceUri ?? '');
  })();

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
      } else if (kind === 'rename' && (renameTarget.current || selectedUri)) {
        const old = renameTarget.current?.uri ?? selectedUri!;
        renameTarget.current = null;
        const next = await files().rename(workspaceUri, old, name);
        movedTo(old, { uri: next, name });
        await reloadTree();
        setStatus(`Renamed to ${name}`);
      } else if (kind === 'copy' && selectedUri) {
        await files().copy(workspaceUri, selectedUri, workspaceUri, name);
        await refresh(workspaceUri);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  /** The file is gone from disk: it leaves every group, and each group that showed it picks its fallback. */
  const deleteEverywhere = (uri: string) => {
    const before = editorTabs();
    const wasSplit = isSplit(before);
    const was = before.active;
    editorTabs().close(uri);
    const now = editorTabs();
    if (!now.active[0]) {
      setSelectedUri(null);
      setLang('plaintext');
      setDirty(false);
      return;
    }
    // A split that ended: the split effect shows the surviving group.
    if (wasSplit && !isSplit(now)) {
      return;
    }
    ([0, 1] as GroupId[]).forEach((group) => {
      const next = now.tabs.find((t) => t.uri === now.active[group]);
      if (was[group] === uri && next) {
        void (group === focusedGroupRef.current ? loadFile(next, undefined, group) : showInGroup(next, group));
      }
    });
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
              if (splitOn) {
                deleteEverywhere(selectedUri);
              } else {
                editorTabs().close(selectedUri);
                setSelectedUri(null);
                setLang('plaintext');
                setDirty(false);
              }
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
    openLicenses: settings.openLicenses,
    openStatusItems: () => setStatusItemsOpen(true),
    openCustomizeKeys: () => setCustomizeOpen(true),
    sidebarOpen,
    fileAction: (kind) => {
      renameTarget.current = null;
      if (kind === 'delete') {
        deleteSelected();
        return;
      }
      setNameKind(kind);
      setNameValue(kind === 'rename' ? (selectedName ?? '') : selectedName ? `copy-${selectedName}` : 'copy.txt');
    },
  });

  const commandIds = new Set([...listCommands().map((cmd) => cmd.id), SHOW_PALETTE_COMMAND_ID]);
  const editorIds = new Set(EDITOR_MENU_COMMANDS.map((cmd) => cmd.id));
  const menuCommands: MenuCommands = {
    has: (id) => commandIds.has(id),
    run: (id) => void executeCommand(id),
    checked: (id) =>
      id === 'editor.action.toggleWordWrap'
        ? wrapOn
        : id === 'workbench.action.toggleSidebarVisibility'
          ? sidebarOpen
          : id === 'workbench.action.togglePanel'
            ? panelOpen
            : id === 'editor.action.toggleMinimap'
              ? getConfiguration('editor.minimap.enabled') === true
              : id === 'workbench.action.toggleAutoSave'
                ? autoSaveMode() !== 'off'
                : undefined,
    enabled: (id) =>
      editorIds.has(id) || id === 'editor.action.toggleWordWrap'
        ? !!activeTextUri
        : id === 'workbench.action.debug.continue'
          ? !!debugStopped
          : id.startsWith('brcode.') && id.endsWith('File')
            ? !!selectedUri
            : true,
  };

  const overlayOpen =
    paletteOpen || quickOpen || menuOpen || statusItemsOpen || !!nameKind || settings.settingsOpen || settings.licensesOpen || moreOpen || customizeOpen || commands.overlayOpen;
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
        agents: agentsMode !== 'closed',
      });
      if (target !== 'background') {
        exitArmedAt.current = null;
      }
      switch (target) {
        case 'drawer':
          setSidebarOpen(false);
          break;
        case 'diff':
          // Closing an extension's comparison answers it, so Back only leaves it.
          if (extDiffId) {
            leaveExtDiff();
          } else {
            closeDiff();
          }
          break;
        case 'panel':
          setPanelOpen(false);
          break;
        case 'agents':
          if (agentsBack(agentsMode) === 'return') {
            returnToAgents();
          } else {
            leaveWindow();
          }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the diff functions read only what is listed
  }, [overlayOpen, sidebarOpen, orientation, panelOpen, diffName, extDiffId, webviewPanels, openViews.views, autoSave, setStatus, agentsMode]);

  useEffect(() => {
    syncSplit();
    // syncSplit reads the store and refs only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [splitOn, splitFraction]);
  // Portrait shows one group (the split is remembered); landscape brings the split back.
  useEffect(() => {
    if (orientation === 'portrait') {
      editorTabs().fold(focusedGroupRef.current);
      return;
    }
    if (!editorTabs().unfold()) {
      return;
    }
    void (async () => {
      syncSplit();
      const state = editorTabs();
      const [first, last] = state.active;
      const tabOf = (uri: string | null) => state.tabs.find((t) => t.uri === uri);
      const lastTab = tabOf(last);
      const firstTab = tabOf(first);
      // Group 1 first: it joins the live buffer of group 0 before group 0 moves on.
      if (lastTab) {
        await showInGroup(lastTab, 1);
      }
      if (firstTab && first !== selectedUriRef.current) {
        await showInGroup(firstTab, 0);
        selectedUriRef.current = firstTab.uri;
        setSelectedUri(firstTab.uri);
        setLang(contributedLanguage(firstTab.name) ?? languageOf(firstTab.name));
      }
    })();
    // Only a rotation (or the layout setting) moves the groups.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orientation]);
  useEffect(() => watchEditorTabs(), []);
  useEffect(() => publishEditor({ uri: activeTextUri, diff: extDiffId }, true), [activeTextUri, extDiffId]);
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
      shownGroupOf: (uri) => {
        const shown = activeTextRef.current;
        if (!shown) {
          return null;
        }
        const focused = focusedGroupRef.current;
        if (shown === uri) {
          return focused;
        }
        const other = focused === 0 ? 1 : 0;
        const state = useEditorTabs.getState();
        return isSplit(state) && state.active[other] === uri ? other : null;
      },
      applyEdits: (edits, group) => monaco.current?.applyEdits(edits, group),
      select: (range, reveal, group) => afterEditorReady((m) => m.setSelection(range, reveal, group)),
      saveActive: (group = focusedGroupRef.current) =>
        new Promise<boolean>((resolve) => {
          const groupDirty = group === focusedGroupRef.current ? useWorkspaceStore.getState().dirty : dirtyGroups.current[group];
          if (!groupDirty) {
            resolve(true);
          } else if (onSaveRef.current(group)) {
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
  // Code mode docks the sidebar itself; a wide portrait screen docks it only in the Agents Window.
  const dockAgents = inAgents && !landscape && width >= AGENTS_DOCK_MIN_WIDTH;

  const activityPart = (
    <ActivityBar
      landscape={landscape}
      active={activeActivity}
      sidebarOpen={sidebarOpen}
      panelOpen={panelOpen}
      scmCount={scm.changes.length}
      agentCount={agentWaiting(waitingRequests, agentIds).length + callingSessions.length}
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
      onRefresh={reloadTree}
      explorerMenu={explorerMenu}
      explorerRootUri={explorerRoot}
      onMove={(entry, dir) => void transfer(entry, dir, true)}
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
      openViews={openViews.views}
      activeViewId={openViews.activeId}
      onSelectView={(viewType) => {
        setExtPanelHandle(null);
        selectOpenView(viewType);
        setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
      }}
      onCloseView={openViews.close}
      webviewPanels={webviewPanels}
      extPanelHandle={extPanelHandle}
      onSelectPanel={(handle) => {
        setExtPanelHandle(handle);
        setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
      }}
      onOpenAgentsWindow={
        inAgents
          ? undefined
          : () => {
              if (agentsMode === 'closed') {
                underAgents.current = inFront;
              }
              setAgentsMode(enterAgents);
              setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
            }
      }
      onShowExtensions={() => setActiveActivity('extensions')}
      onStatus={setStatus}
    />
  );
  const showActivity = (id: ActivityId) => {
    setActiveActivity(id);
    setSidebarOpen(true);
  };
  const openFiles = () => {
    const next = openExplorer(layout);
    setActiveActivity(next.activeActivity);
    setSidebarOpen(next.sidebarOpen);
  };
  const openPalette = () => {
    setPaletteQuery('');
    setPaletteOpen(true);
  };
  const toggleTerminal = () => {
    const next = toggleTerminalPanel(panelOpen, panelTab);
    setPanelOpen(next.open);
    setPanelTab(next.tab);
  };

  const keysBar = <ExtraKeysBar key="keys" onMore={() => setMoreOpen(true)} />;
  const activityRow = landscape ? null : <Fragment key="activity">{activityPart}</Fragment>;

  const mainColumn = (
    <View style={styles.mainCol}>
      <View style={styles.mainCol}>
        {inAgents ? (
          <AgentsBar
            session={session}
            sessions={sessions}
            groups={agentGroups}
            changes={scm.changes.length}
            appActions={[
              { label: 'Files', onPress: openFiles },
              { label: 'Command palette', onPress: openPalette },
              ...(debugStopped
                ? [
                    { label: 'Continue', onPress: () => continueDebug() },
                    { label: 'Stop', onPress: () => stopDebug() },
                  ]
                : []),
              { label: 'Terminal', onPress: toggleTerminal },
              ...extDiffs.map((d) => ({ label: d.title, onPress: () => showExtDiff(d) })),
            ]}
            commands={menuCommands}
            onAppMenu={menuTray.open}
            onBack={leaveWindow}
            onSessions={() => showActivity('agent')}
            onChanges={() => showActivity('scm')}
            onStart={(group) => void sessionStart.start(group)}
            onCloseSession={(gone) => closeSession(gone, openViews.close)}
          />
        ) : (
        <TitleBar
          tokens={tokens}
          workspaceName={getWorkspaceIdentity()?.folders[0]?.name}
          openFile={diffName ? { name: diffName, dirty: false } : selectedUri && selectedName ? { name: selectedName, dirty } : null}
          debugStopped={!!debugStopped}
          onFiles={openFiles}
          onPalette={openPalette}
          commands={menuCommands}
          onRun={() => void onRunActive()}
          onContinueDebug={() => continueDebug()}
          onStopDebug={() => stopDebug()}
          onTerminal={toggleTerminal}
          onMenu={menuTray.open}
        />
        )}
        {inAgents && session && sessionStart.starting ? (
          <AgentsStarting starting={sessionStart.starting} onRetry={(group) => void sessionStart.start(group)} />
        ) : null}
        {agentsMode === 'away' ? <BackToAgents onPress={returnToAgents} /> : null}
        {/* The row is always there: adding it later would remount the editor and every session. */}
        <View style={styles.centralRow}>
        {dockAgents ? <View style={styles.agentsDock}>{sidebarInner}</View> : null}
        <EditorArea
          tokens={tokens}
          monacoRef={monaco}
          tabs={group0Tabs}
          splitUi={
            landscape
              ? {
                  split: splitOn,
                  tabs1: group1Tabs,
                  active: groupActive,
                  fraction: splitFraction,
                  focused: focusedGroup,
                  onSplitTab: (uri) => void splitTab(uri),
                  onCloseGroup: closeGroupAt,
                  onFraction: (fraction) => editorTabs().setFraction(fraction),
                }
              : undefined
          }
          diffName={diffName}
          extDiffs={{ list: extDiffs, shownId: extDiffId, onShow: showExtDiff, onClose: closeExtDiff }}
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
          onCloseView={(viewType) => closeTabSession(`view:${viewType}`, () => openViews.close(viewType))}
          onClosePanel={(handle) => closeTabSession(`panel:${handle}`, () => disposeExtWebviewPanel(handle))}
          onOpenTab={(tab, group) => void loadFile(tab, undefined, group)}
          onCloseTab={(uri, isDirty, group = focusedGroupRef.current) =>
            // A file open in both groups only leaves this one: nothing is lost.
            confirmIfDirty(() => closeTab(uri, group), isDirty && !groupUris(editorTabs(), group === 0 ? 1 : 0).includes(uri))
          }
          onCloseOthers={(uri, group) => closeMany(uri, 'others', group)}
          onCloseToRight={(uri, group) => closeMany(uri, 'right', group)}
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
          onDirty={(isDirty, group = 0) => {
            dirtyGroups.current[group] = isDirty;
            if (group === focusedGroupRef.current) {
              setDirty(isDirty);
            }
          }}
          onText={(text, ack) => void onText(text, ack)}
          onBufferText={(uri, text, versionId) => {
            if (uri === activeTextRef.current) {
              autoSave.touch();
            }
            editorTabs().setText(uri, text);
            syncExtHostDocument(toFileUri(uri), text, versionId);
          }}
          onCursor={(nextLine, nextCol, group = 0) => {
            if (group === focusedGroupRef.current) {
              setLine(nextLine);
              setCol(nextCol);
            }
          }}
          onSelection={(selection, visibleRange, group = 0) => {
            if (group === focusedGroupRef.current) {
              publishEditor({ uri: activeTextRef.current, diff: extDiffRef.current, selection, visibleRange });
            }
          }}
          onToggleBreakpoint={commands.onToggleBreakpoint}
          onFocusChange={(focused) => {
            if (!focused && autoSaveMode() === 'onFocusChange') {
              autoSave.flush();
            }
          }}
          onFocusGroup={onFocusGroup}
          onReady={() => {
            // A fresh page starts with one editor: say again if the groups are split.
            splitSent.current = false;
            syncSplit();
            monaco.current?.wrap(wrapOn);
            monaco.current?.font(fontSize);
            monaco.current?.options(monacoOptionsFor(layoutMode));
            void (async () => {
              // A remounted page is empty: each group shows its tab again, group 1 first so a shared file joins one buffer.
              const state = editorTabs();
              const [first, last] = state.active.map((uri) => state.tabs.find((t) => t.uri === uri));
              if (isSplit(state) && last) {
                await showInGroup(last, 1);
              }
              if (first) {
                await showInGroup(first, 0);
              }
              // Work queued for the page runs last, so it wins over the reload.
              const pending = pendingEditor.current ?? diffRef.current?.show;
              pendingEditor.current = null;
              if (pending && monaco.current) {
                pending(monaco.current);
              }
            })();
          }}
          onOpenConflict={(entry) => void loadFile(entry)}
          agents={
            inAgents
              ? { empty: session ? null : <AgentsEmpty groups={agentGroups} starting={sessionStart.starting} onStart={(group) => void sessionStart.start(group)} /> }
              : undefined
          }
        />
        </View>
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
        {inAgents ? null : (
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
        )}
        {landscape ? null : <EdgeSwipe enabled={!layout.sidebarOpen} panelExtent={layout.panelOpen ? panelHeight + 14 : 0} onOpen={() => setSidebarOpen(true)} />}
        {landscape ? null : (
          <Drawer open={layout.sidebarOpen && !dockAgents} onClose={() => setSidebarOpen(false)}>
            {dockAgents ? null : sidebarInner}
          </Drawer>
        )}
      </View>
      {/* Above the keyboard when it is up, else above the activity bar. Keyed: a swap keeps both mounted. */}
      {keyboard > 0 ? [activityRow, keysBar] : [keysBar, activityRow]}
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
      {closeQuestion}
      <WorkbenchMenu anchor={menuTray.anchor} onClose={menuTray.close} commands={menuCommands} />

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
      <HintLayer onCommand={(id, args) => void executeCommand(id, args)} />
      {moreOpen ? <MoreSheet onClose={() => setMoreOpen(false)} onCustomize={() => setCustomizeOpen(true)} /> : null}
      {customizeOpen ? <CustomizeKeys onClose={() => setCustomizeOpen(false)} onOpenSettings={openLayoutSetting} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  landscapeRow: { flex: 1, flexDirection: 'row' },
  mainCol: { flex: 1, minWidth: 0 },
  centralRow: { flex: 1, flexDirection: 'row' },
  agentsDock: { width: AGENTS_DOCK_WIDTH },
});
