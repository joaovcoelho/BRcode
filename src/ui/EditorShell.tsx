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
import { documentation } from '../host/agentGuide';
import { EDITOR_MENU_COMMANDS, executeCommand, listCommands } from '../host/commands';
import { SHOW_PALETTE_COMMAND_ID } from '../host/workbench';
import { FileError, list, read, resolveOpenUri, type FileEntryDTO } from '../host/files';
import { toAbs } from '../core/files';
import { syncWorkspace } from '../host/mirror';
import {
  closeFolder as unpublishFolder,
  getWorkspaceIdentity,
  openFolder as publishFolder,
  relativeToWorkspace,
  resumeFolder,
  toFileUri,
} from '../host/workspace';
import { isUntitled, openUntitled, saveActive, syncOpened } from '../host/workingCopy';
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
import { askEditorPage, pageAnswered, pageEdits, setEditorBridge } from '../services/editorBridge';
import { diff as scmDiff, refreshScm, type ScmChangeDTO } from '../host/scm';
import { runActive, runFailureMessage } from '../host/run';
import { clipboard, moveTaskToBack } from '../host/app';
import { DeviceCheck, deviceCheckWillAutoOpen } from './DeviceCheck';
import { AgentWorkBridge } from './AgentWorkBridge';
import { startsOnSession, takeStoppedNotice } from './agentWork';
import { UpdateDialog } from './UpdateDialog';
import { checkForUpdates } from '../host/updates';
import { openPageInBrowser } from '../host/pageBrowser';
import { hasScripts, OUTSIDE_FOLDER, pageOf, pageScripts, type AllowedPage } from '../host/pageScripts';
import { baseStat, flushHotExit, loadHotExit, scheduleHotExit, staleUris } from '../host/hotExit';
import { chromeTokens } from '../host/themes';
import type { RangeDTO, SaveAck } from './monaco/protocol';
import { HoverOverlay } from './hover';
import { EmptyWorkspace } from './EmptyWorkspace';
import {
  editorTab,
  formatFileError,
} from './explorer';
import { ActivityBar } from './ActivityBar';
import { ScriptQuestion } from './HtmlPreview';
import { isPicture, type PictureInfo } from './ImagePreview';
import { isPdfPreview } from './PdfPreview';
import { GUIDE_NAME, languageOf } from './languageOf';
import {
  ACTIVITY_BAR_SIZE,
  WORKBENCH_CHROME_HEIGHT,
  DEFAULT_PANEL_FRACTION,
  DEFAULT_PANEL_HEIGHT,
  type ActivityId,
  backTarget,
  clampPanelHeight,
  dismissSidebarAfterPick,
  isSecondBack,
  toLayoutDTO,
  useKeyboardInset,
  EXTRA_KEYS_HEIGHT,
  type PanelTabId,
} from './layout';
import { getConfiguration, isUserSettingsUri, onConfigurationChange, readUserSettings, userSettingsUri } from '../host/configuration';
import { monacoOptionsFor, wordWrapSetting, wrapStateFor } from './layout/monacoOptions';
import { useLayoutMode } from './layout/policy';
import { Drawer } from './overlays/Drawer';
import { EdgeSwipe } from './overlays/EdgeSwipe';
import { QuickAccess } from './overlays/QuickAccess';
import { closeQuickAccess, showQuickAccess, useQuickAccess } from './quickAccess';
import { addRecentFile } from '../host/quickHistory';
import { useExtensionFocus } from '../services/extensionFocus';
import { ExtensionProgress, ExtensionRequests, QuickInput } from './overlays/QuickInput';
import type { MonacoHandle } from './MonacoEditor';
import { nameOf } from './ScmView';
import { captureKeyboard, hide as hideKeyboard, useBarVisible, useKeyboardState } from './keyboard/controller';
import { ExtraKeysBar } from './keyboard/ExtraKeysBar';
import { CustomizeKeys } from './keyboard/CustomizeKeys';
import { MoreSheet } from './keyboard/MoreSheet';
import { HintLayer } from './overlays/HintLayer';
import { useSuppressed, watchKeyboards } from './keyboard/physical';
import { PhysicalKeyboardCard } from './keyboard/PhysicalKeyboardCard';
import BRKeyGate from '../../specs/BRKeyGateNativeComponent';
import { BubbleLayer } from './overlays/BubbleLayer';
import { groupUris, isSplit, useEditorTabs, newUntitled, useHotExit, type GroupId, type Tab } from './useEditorTabs';
import { EditorArea } from './shell/EditorArea';
import {
  CodeActionsDialog,
  ConfirmDialog,
  LicensesDialog,
  NameDialog,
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
import { dirtyNamesAmong, hasPreview, isHtml, isSvg, tabsToClose, type CloseMode } from './shell/tabMenu';
import { TitleBar } from './shell/TitleBar';
import { WorkbenchFrame } from './shell/WorkbenchFrame';
import { useTrayAnchor } from './shell/DropTray';
import { WorkbenchMenu, type MenuCommands } from './shell/WorkbenchMenu';
import { useKeybindings } from './shell/useKeybindings';
import { changedOnDisk, isInternalPath, autoSaveMode, saveRequest, silentReplyMatches, useAutoSave } from './shell/useAutoSave';
import { STATUS_TOAST_MS, useToasts } from './shell/useToasts';
import { useSettings } from './shell/useSettings';
import { SettingsView } from './SettingsView';
import { settingLine } from './settings/filter';
import { useWorkbenchFeeds } from './shell/useWorkbenchFeeds';
import { useTerminal } from './shell/useTerminal';
import { useTerminalPanelRequests } from './shell/TerminalTabs';
import { PageLayers, PreviewShield } from './shell/PageLayers';
import { pagesAfter, usePagePreview, type Pages } from './shell/usePagePreview';
import { useWorkbenchCommands } from './shell/useWorkbenchCommands';
import { useWorkspaceSearch } from './shell/useWorkspaceSearch';
import { useExplorer } from './shell/useExplorer';
import { useExplorerActions } from './shell/useExplorerActions';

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
  const [error, setError] = useState<string | null>(null);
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
  const barShown = useBarVisible();
  const barRoom = barShown && !keyboard ? EXTRA_KEYS_HEIGHT : 0;
  const keysGated = useSuppressed();
  const typingIn = useKeyboardState().surface;
  // ponytail: dragged height lives in state only; persist it in user settings if people ask.
  const [panelPx, setPanelPx] = useState<number | null>(null);
  const panelHeight = clampPanelHeight(
    panelPx ?? Math.round(usableHeight * DEFAULT_PANEL_FRACTION),
    usableHeight - barRoom,
    keyboard,
    typingIn === 'terminal',
    orientation === 'landscape' ? WORKBENCH_CHROME_HEIGHT - ACTIVITY_BAR_SIZE : WORKBENCH_CHROME_HEIGHT,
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
  useTerminalPanelRequests(panelTab, setPanelOpen, setPanelTab);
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
  const tabsOpened = useEditorTabs((s) => s.opened);
  const previews = useEditorTabs((s) => s.previews);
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
  const listOpen = useQuickAccess((s) => s.open);
  const search = useWorkspaceSearch(workspaceUri);
  const { bindings, runChord, chords, onHardwareKey } = useKeybindings(workspaceUri);
  const wrapSetting = wordWrapSetting();
  const [wrapOn, setWrapOn] = useState(() => wrapStateFor(wrapSetting));
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const openSettingsJsonAt = (key?: string) => {
    const uri = userSettingsUri();
    if (uri) {
      // An unset key has no line (0): the file opens at the top.
      const at = key ? settingLine(editorTabs().dirty[uri]?.text ?? readUserSettings(), key) : undefined;
      void loadFile({ uri, name: 'settings.json' }, at);
    }
  };
  const settings = useSettings(monaco, openSettingsJsonAt);
  const {fontSize, bumpFont} = settings;
  const [moreOpen, setMoreOpen] = useState(false);
  const openLayoutSetting = () => openSettingsJsonAt('brcode.extraKeys.layout');
  const [deviceCheckOpen, setDeviceCheckOpen] = useState(false);
  const [launchCardsDone, setLaunchCardsDone] = useState(() => !deviceCheckWillAutoOpen());
  // Start cards come one at a time: this message, then Device Check, then the update.
  const [killNotice, setKillNotice] = useState(takeStoppedNotice);
  // Started from a notification: the editor stays blank until its session is there, not the restored file first.
  const [landing, setLanding] = useState(startsOnSession);
  useEffect(() => {
    if (landing) {
      const limit = setTimeout(() => setLanding(false), 10_000);
      return () => clearTimeout(limit);
    }
  }, [landing]);
  useEffect(() => {
    if (bootDone) {
      void checkForUpdates({manual: false});
    }
  }, [bootDone]);
  // The comparison over the buffer editor: a transient "<file> (Diff)" tab that Back closes, or (with an id) an extension's.
  const [diff, setDiff] = useState<{ name: string; id?: string; show: (m: MonacoHandle) => void } | null>(null);
  const diffRef = useRef(diff);
  diffRef.current = diff;
  const [pictures, setPictures] = useState<[PictureInfo | null, PictureInfo | null]>([null, null]);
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
  /** A notification leads to its place with nothing over it. */
  const uncover = () => {
    closeQuickAccess();
    setMoreOpen(false);
    setNameKind(null);
    setStatusItemsOpen(false);
    setCustomizeOpen(false);
    setDeviceCheckOpen(false);
    settings.settingsProps.onClose();
    settings.licensesProps.onClose();
    menuTray.close();
  };
  const shownKey = openViews.activeId ? `view:${openViews.activeId}` : extPanelHandle ? `panel:${extPanelHandle}` : null;
  const openAgentSession = (key: string) => {
    const found = sessions.find((s) => s.key === key);
    if (!found) {
      return;
    }
    // The same session keeps what was typed and its keyboard.
    if (key !== shownKey) {
      hideKeyboard();
    }
    uncover();
    showSession(found);
    setSidebarOpen(false);
    setLanding(false);
  };
  const showAgentList = () => {
    uncover();
    setActiveActivity('agent');
    setSidebarOpen(true);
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
  const shownName = tabs.find((t) => t.uri === selectedUri)?.name ?? '';
  // A picture or a PDF: a file with no text, so no editor, line or saved state.
  const pictureShown = !!selectedUri && (isPicture(shownName) || isPdfPreview(shownName) || (isSvg(shownName) && !!previews[focusedGroup][selectedUri]));
  const editorCovered = pictureShown || !!activeWebview || !!extPanelHandle || !!openViews.activeId;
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
  const [saving] = useState(saveRequest);
  /** Every save starts here, so a silent (autosave) flag cannot outlive its request. A silent save names its file and group. */
  const requestSave = (silent: boolean, group: GroupId = focusedGroupRef.current, uri: string | null = null) => {
    silentSave.current = silent;
    silentUri.current = silent ? uri : null;
    saving.ask();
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
            saving: saving.running(),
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
      if (activeTextRef.current === uri && !saving.running()) {
        requestSave(true, group, uri);
      }
    },
  });
  const exitArmedAt = useRef<number | null>(null);
  const explorer = useExplorer(workspaceUri, setError);
  const {
    entries,
    childrenByUri,
    setChildrenByUri,
    revealUri,
    setRevealUri,
    refresh,
    reloadTree,
    onOpenDir,
    explorerRoot,
  } = explorer;
  const selectedName =
    entries.concat(Object.values(childrenByUri).flat()).find((e) => e.uri === selectedUri)?.name ??
    tabs.find((t) => t.uri === selectedUri)?.name;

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
      const uri = await pickFolder();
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
      void loadFile(active, undefined, undefined, undefined, true);
    }
  };

  restoreRef.current = restoreSession;

  /** The text of a tab without unsaved edits. An untitled one has no file: it is empty. */
  const savedText = async (uri: string): Promise<{ text: string }> => {
    if (isUntitled(uri)) {
      return { text: '' };
    }
    return isUserSettingsUri(uri) ? { text: readUserSettings() } : read(uri);
  };

  /** An SVG opens as a picture; from then on its tab keeps the view the user chose. */
  const svgsSeen = useRef(new Set<string>());
  /** `keepSidebar`: nobody picked this file, so what the user looks at stays. */
  const loadFile = async (opened: { uri: string; name: string }, line?: number, groupArg?: GroupId, select?: RangeDTO, keepSidebar = false) => {
    const dismissSidebar = () => keepSidebar || setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
    // Search, symbols, definitions and extensions name a mirrored file by its file:// uri; tabs, buffers and saves use the workspace uri when SAF has the file.
    const entry = { ...opened, uri: await resolveOpenUri(opened.uri, (uri) => editorTabs().tabs.some((t) => t.uri === uri)) };
    const group = groupArg ?? focusedGroupRef.current;
    if (line && line > 0) {
      editorTabs().setPreview(entry.uri, group, false);
    }
    // Going to a line in the shown file must not reload it: the live buffer holds unsaved text.
    if (line && line > 0 && group === focusedGroupRef.current && entry.uri === activeTextRef.current) {
      withEditor((m) => {
        m.goto(line);
        if (select) {
          m.setSelection(select, true, group);
        }
      });
      dismissSidebar();
      return;
    }
    if (isSvg(entry.name) && !line && !(svgsSeen.current.has(entry.uri) && editorTabs().tabs.some((t) => t.uri === entry.uri))) {
      svgsSeen.current.add(entry.uri);
      showPreview(entry.uri, group, true);
    }
    const outgoing = selectedUriRef.current;
    // A closed tab is discarded, not saved.
    if (outgoing && outgoing !== entry.uri && editorTabs().tabs.some((t) => t.uri === outgoing)) {
      autoSave.flush();
    }
    clearExtTabs();
    setDiff(null); // the page drops its diff on the next load
    if ((isPicture(entry.name) && !matchesCustomEditor(entry.name, customEditorPatterns())) || isPdfPreview(entry.name)) {
      hideKeyboard();
      setActiveWebview(null);
      focusGroup(group);
      dirtyGroups.current[group] = false;
      setDirty(false);
      setSelectedUri(entry.uri);
      dismissSidebar();
      editorTabs().open(editorTab(entry), group);
      setError(null);
      return;
    }
    try {
      const buffered = editorTabs().dirty[entry.uri];
      const loaded = buffered ?? (await savedText(entry.uri));
      if (!buffered && !isUntitled(entry.uri) && !isUserSettingsUri(entry.uri)) {
        void baseStat(entry.uri).then((base) => editorTabs().setBase(entry.uri, base));
        void syncOpened(entry.uri).catch(() => {}); // a failed sync shows in SyncStatus
      }
      const nextLang = contributedLanguage(entry.name) ?? languageOf(entry.name);
      if (matchesCustomEditor(entry.name, customEditorPatterns())) {
        const wv = createWebview(entry.name, customEditorHtml(entry.uri));
        setActiveWebview(wv);
        setLang(nextLang);
        setSelectedUri(entry.uri);
        setDirty(false);
        dismissSidebar();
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
        if (select) {
          m.setSelection(select, true, group);
        }
        m.breakpoints(lines);
      });
      focusGroup(group);
      dirtyGroups.current[group] = !!buffered;
      setLang(nextLang);
      setSelectedUri(entry.uri);
      setBreakLines(lines);
      setDirty(!!buffered);
      dismissSidebar();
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

  const showPreview = (uri: string, group: GroupId, on: boolean) => {
    if (on) {
      hideKeyboard();
    }
    editorTabs().setPreview(uri, group, on);
  };
  const openUriOf = (uri: string) => resolveOpenUri(uri, (known) => editorTabs().tabs.some((t) => t.uri === known));
  const openPreview = async (opened: { uri: string; name: string }, group: GroupId = focusedGroupRef.current) => {
    const entry = { ...opened, uri: await openUriOf(opened.uri) };
    // First, so the source does not show for a moment.
    showPreview(entry.uri, group, true);
    await loadFile(entry, undefined, group);
    if (!editorTabs().tabs.some((t) => t.uri === entry.uri)) {
      showPreview(entry.uri, group, false);
    }
  };
  /** The page that waits for the user's yes before the phone's browser shows it. */
  const [askPage, setAskPage] = useState<{ page: AllowedPage; uri: string } | null>(null);
  const showInBrowser = (page: AllowedPage, uri: string) =>
    openPageInBrowser(page, editorTabs().dirty[uri]?.text).catch((err: unknown) => setStatus(err instanceof Error ? err.message : String(err)));
  const openInBrowser = async (entry: { uri: string; name: string }) => {
    const uri = await openUriOf(entry.uri);
    const page = pageOf(uri);
    if (!page) {
      setStatus(OUTSIDE_FOLDER);
      return;
    }
    const state = pageScripts(page.root, page.file);
    try {
      if (state === 'off' && hasScripts(editorTabs().dirty[uri]?.text ?? (await read(uri)).text)) {
        setAskPage({ page, uri });
        return;
      }
    } catch (err) {
      setStatus(formatFileError(err));
      return;
    }
    await showInBrowser(page, uri);
  };
  const openPreviewRef = useRef(openPreview);
  openPreviewRef.current = openPreview;
  const openPreviewLink = async (link: string, group: GroupId) => {
    const uri = await openUriOf(link);
    const identity = getWorkspaceIdentity();
    const path = (identity && relativeToWorkspace(identity, uri)) ?? toAbs(link);
    const entry = { uri, name: path.split('/').pop() ?? path };
    try {
      await read(uri);
    } catch (err) {
      const missing = err instanceof FileError && err.code === 'NOT_FOUND';
      // A picture or a PDF is not text and may pass the editor's 2 MB: that it is there is enough.
      if (missing || !(isPicture(entry.name) || isPdfPreview(entry.name))) {
        setStatus(missing ? `File not found: ${path}` : formatFileError(err));
        return;
      }
    }
    await (hasPreview(entry.name) ? openPreview(entry, group) : loadFile(entry, undefined, group));
  };
  /** The file with a page on screen in the focused group, or null when something else is. */
  const shownPage = () => {
    const tab = tabs.find((t) => t.uri === selectedUri);
    const covered = extPanelHandle || openViews.activeId || diffName || activeWebview;
    return tab && !covered && hasPreview(tab.name) ? { uri: tab.uri, name: tab.name, on: !!previews[focusedGroup][tab.uri] } : null;
  };
  const leavePreview = () => {
    const shown = shownPage();
    if (!shown?.on || isSvg(shown.name)) {
      return false;
    }
    showPreview(shown.uri, focusedGroup, false);
    return true;
  };
  const leavePreviewRef = useRef(leavePreview);
  leavePreviewRef.current = leavePreview;

  /** The guide is a page to read, so Back leaves it for the tab that was on screen before. */
  const guide = useRef<{ uri: string; from: string | null } | null>(null);
  const openGuide = async () => {
    const uri = await documentation();
    if (selectedUriRef.current !== uri) {
      guide.current = { uri, from: selectedUriRef.current };
    }
    await openPreview({ uri, name: GUIDE_NAME });
  };
  const leaveGuide = () => {
    const opened = guide.current;
    if (!opened || selectedUriRef.current !== opened.uri || editorTabs().dirty[opened.uri]) {
      return false;
    }
    guide.current = null;
    closeTabs([opened.uri], opened.from ?? undefined);
    return true;
  };
  const leaveGuideRef = useRef(leaveGuide);
  leaveGuideRef.current = leaveGuide;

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
    if (isPicture(tab.name) || isPdfPreview(tab.name)) {
      editorTabs().open(tab, group);
      return;
    }
    try {
      const buffered = editorTabs().dirty[tab.uri];
      const loaded = buffered ?? (await savedText(tab.uri));
      withEditor((m) =>
        m.load(loaded.text, contributedLanguage(tab.name) ?? languageOf(tab.name), { uri: tab.uri, dirty: !!buffered }, group, false),
      );
      if (!buffered && !isUntitled(tab.uri)) {
        void syncOpened(tab.uri).catch(() => {});
      }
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

  /** Search: the "Replace Preview" comparison of a file, and the old text of one Undo did not restore. */
  const showReplacePreview = (name: string, original: string, modified: string) => {
    const show = (m: MonacoHandle) => m.diff(original, modified, contributedLanguage(name) ?? languageOf(name));
    clearExtTabs();
    setActiveWebview(null);
    withEditor(show);
    setDiff({ name: `${name} ↔ ${name} (Replace Preview)`, show });
    setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
  };
  const showOldText = (name: string, text: string) => {
    const buf = newUntitled(openUntitled);
    setDiff(null);
    withEditor((m) => m.load(text, languageOf(name), { uri: buf.uri, dirty: true }));
    setSelectedUri(buf.uri);
    setLang(languageOf(name));
    editorTabs().open({ uri: buf.uri, name: buf.name });
    editorTabs().setText(buf.uri, text);
    setDirty(true);
    setSidebarOpen((open) => dismissSidebarAfterPick(orientation, open));
  };

  const onText = async (text: string, ack: SaveAck) => {
    const ok = await saveBuffer(text, ack);
    const waiter = saveWaiter.current;
    saveWaiter.current = null;
    waiter?.(ok);
  };

  /** True when the file was written without a sync conflict. */
  const saveBuffer = async (text: string, ack: SaveAck): Promise<boolean> => {
    if (!saving.answer()) {
      return false;
    }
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
    const buf = newUntitled(openUntitled);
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
      resetFolder();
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
    if (!workspaceUri || !name) {
      return;
    }
    try {
      if (kind === 'file' || kind === 'folder') {
        await createEntry(kind, name);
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
      } else if (kind === 'rename') {
        await renameEntry(name);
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

  const {
    renameTarget,
    transfer,
    explorerMenu,
    createEntry,
    renameEntry,
    pickFolder,
    resetFolder,
    askDelete,
    deleteDialogProps,
  } = useExplorerActions({
    workspaceUri,
    selectedUri,
    selectedUriRef,
    files,
    editorTabs,
    loadFile,
    openPreview,
    openInBrowser,
    deleteEverywhere,
    cancelAutoSave: autoSave.cancel,
    setSelectedUri,
    setLang,
    bufferUri: (uri, group) => monaco.current?.bufferUri(uri, group),
    setStatus,
    setError,
    setNameKind,
    setNameValue,
    explorer,
  });

  const deleteSelected = () => {
    if (!workspaceUri || !selectedUri) {
      return;
    }
    askDelete('Delete file?', selectedName ?? 'This file will be removed.', async () => {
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
    });
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps -- files() is one service for the life of the shell
  const walkFolder = useCallback(async () => (workspaceUri ? files().walkFiles(workspaceUri, workspaceUri) : []), [workspaceUri]);
  const editorLines = async () => {
    const uri = activeTextRef.current;
    return uri ? (useEditorTabs.getState().dirty[uri]?.text ?? (await savedText(uri)).text).split('\n') : null;
  };

  // The files the search box lists under "recently opened".
  useEffect(() => {
    const identity = getWorkspaceIdentity();
    const name = editorTabs().tabs.find((t) => t.uri === selectedUri)?.name ?? selectedUri?.split('/').pop();
    if (!identity || !selectedUri || !name || isUntitled(selectedUri)) {
      return;
    }
    let path: string | null = null;
    try {
      path = relativeToWorkspace(identity, selectedUri);
    } catch {
      // a file outside the folder is listed by its name
    }
    void addRecentFile(identity.id, { uri: selectedUri, name, path: path ?? selectedUri.replace(/^file:\/\//, '') });
  }, [selectedUri]); // eslint-disable-line react-hooks/exhaustive-deps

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
    terminal.attach(session.id);
    setPanelOpen(true);
    setPanelTab('terminal');
    terminal.resize();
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
    setDeviceCheckOpen,
    onSave,
    onNewUntitled,
    closeFolder,
    // Close Editor closes the active tab, so its dirty flag decides the prompt, as the tab's X does.
    closeTab: (uri: string) => confirmIfDirty(() => closeTab(uri)),
    loadFile,
    onRunActive,
    bumpFont,
    openSettings: settings.openSettings,
    openLicenses: settings.openLicenses,
    openGuide,
    previewShown: (on) => {
      const shown = shownPage();
      if (shown) {
        showPreview(shown.uri, focusedGroup, on ?? !shown.on);
      } else {
        setStatus('Open a Markdown or HTML file first');
      }
    },
    pageInBrowser: () => {
      const tab = tabs.find((t) => t.uri === selectedUri);
      if (tab && isHtml(tab.name)) {
        void openInBrowser(tab);
      } else {
        setStatus('Open an HTML file first');
      }
    },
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
    listOpen || menuOpen || statusItemsOpen || !!nameKind || settings.settingsOpen || settings.licensesOpen || moreOpen || customizeOpen || commands.overlayOpen;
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
          if (leaveGuideRef.current() || leavePreviewRef.current()) {
            exitArmedAt.current = null;
          } else if (isSecondBack(exitArmedAt.current, Date.now(), STATUS_TOAST_MS)) {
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
  useEffect(() => watchKeyboards(), []);
  useEffect(() => publishEditor({ uri: activeTextUri, diff: extDiffId }, true), [activeTextUri, extDiffId]);
  // The Explorer's current row: the latest of the file that came on screen and the row tapped.
  const [currentUri, setCurrentUri] = useState(activeTextUri);
  useEffect(() => {
    if (activeTextUri) {
      setCurrentUri(activeTextUri);
    }
  }, [activeTextUri]);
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
      preview: (uri) => openPreviewRef.current({ uri, name: toAbs(uri).split('/').pop() ?? uri }),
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
      // To the page an empty list is flush's question, so an extension's empty edit is not sent.
      applyEdits: (edits, group) => edits.length > 0 && monaco.current?.applyEdits(edits, group),
      // An empty list of edits asks the page for the text it has not sent yet.
      flush: () => askEditorPage(monaco.current ? () => monaco.current?.applyEdits([], 0) : undefined).then(() => {}),
      replaced: (change) => askEditorPage(monaco.current ? () => monaco.current?.applyEdits(pageEdits(change), 0, change.saved) : undefined),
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

  const tokens = chromeTokens(settings.themeId);
  const shared = useShared();

  const now: Pages = { sidebarOpen, activeActivity, panelOpen, panelTab };
  const keepPages = (next: Pages) => {
    setActiveActivity(next.activeActivity);
    setSidebarOpen(next.sidebarOpen);
    setPanelOpen(next.panelOpen);
    setPanelTab(next.panelTab);
  };
  const { shown, held, press } = usePagePreview(now, keepPages);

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
      active={shown.activeActivity}
      sidebarOpen={shown.sidebarOpen}
      panelOpen={shown.panelOpen}
      scmCount={scm.changes.length}
      agentCount={agentWaiting(waitingRequests, agentIds).length + callingSessions.length}
      tokens={tokens}
      press={press}
    />
  );

  const sidebarPage = (id: ActivityId) => (
    <SidebarPane
      tokens={tokens}
      landscape={landscape}
      sidebarOpen={layout.sidebarOpen || shown.sidebarOpen}
      activeActivity={id}
      workspaceName={getWorkspaceIdentity()?.folders[0]?.name}
      entries={entries}
      expanded={expanded}
      childrenByUri={childrenByUri}
      scm={scm}
      search={search}
      onOpenHit={({uri, name, line: at, range}) => {
        hideKeyboard();
        void loadFile({uri, name}, at, undefined, range);
      }}
      onOpenFolder={() => void openFolder()}
      onPreviewReplace={showReplacePreview}
      onShowText={showOldText}
      debugStopped={debugStopped}
      breakLines={breakLines}
      revealUri={revealUri}
      onRevealed={() => setRevealUri(null)}
      currentUri={currentUri}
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
      onOpenFile={(entry) => {
        setCurrentUri(entry.uri);
        onOpenFile(entry);
      }}
      onOpenDir={(entry) => {
        setCurrentUri(entry.uri);
        void onOpenDir(entry);
      }}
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
  const sidebarShown = shown.sidebarOpen ? shown.activeActivity : null;
  const openFiles = () => keepPages(pagesAfter('files', now));
  const openPalette = () => showQuickAccess('>', { restore: captureKeyboard() });
  const toggleTerminal = () => keepPages(pagesAfter('terminal', now));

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
          press={press}
          onSearch={(anchor) => showQuickAccess('', { help: true, anchor, restore: captureKeyboard() })}
          commands={menuCommands}
          onRun={() => void onRunActive()}
          onContinueDebug={() => continueDebug()}
          onStopDebug={() => stopDebug()}
          onMenu={menuTray.open}
        />
        )}
        {inAgents && session && sessionStart.starting ? (
          <AgentsStarting starting={sessionStart.starting} onRetry={(group) => void sessionStart.start(group)} />
        ) : null}
        {agentsMode === 'away' ? <BackToAgents onPress={returnToAgents} /> : null}
        {/* The row is always there: adding it later would remount the editor and every session. */}
        <View style={styles.centralRow}>
        {dockAgents ? (
          <View style={styles.agentsDock}>
            <PageLayers page={activeActivity} shown={shown.activeActivity}>{sidebarPage}</PageLayers>
          </View>
        ) : null}
        <EditorArea
          tokens={tokens}
          monacoRef={monaco}
          tabs={group0Tabs}
          opened={tabsOpened}
          preview={{ on: previews, onShow: showPreview, onOpenLink: (uri, group) => void openPreviewLink(uri, group), onBrowser: (tab) => void openInBrowser(tab), onStuck: (tab, group) => {
            showPreview(tab.uri, group, false);
            setStatus(`${tab.name} stopped responding, so its preview was closed.`);
          } }}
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
          onPictureInfo={(group, info) => setPictures((was) => (group === 0 ? [info, was[1]] : [was[0], info]))}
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
          onQuickOpen={() => showQuickAccess('')}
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
          onSavedText={(uri, text, versionId) => pageAnswered(uri) || syncExtHostDocument(toFileUri(uri), text, versionId)}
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
          onChord={runChord}
          chords={chords}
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
        {landing ? <View testID="landing-cover" style={[StyleSheet.absoluteFill, { backgroundColor: tokens.bg }]} /> : null}
        </View>
        {layout.panelOpen || shown.panelOpen ? (
          <PanelHandle
            over={!layout.panelOpen}
            hidden={!shown.panelOpen}
            panHandlers={panelResponder.panHandlers}
            height={panelHeight}
            usableHeight={usableHeight}
            onStep={(direction) => setPanelPx(stepPanelHeight(panelHeight, usableHeight, direction))}
          />
        ) : null}
        <PanelArea
          tokens={tokens}
          panelOpen={layout.panelOpen}
          shownOpen={shown.panelOpen}
          shownTab={shown.panelTab}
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
          hasFile={!!selectedUri && !pictureShown}
          picture={pictureShown ? pictures[focusedGroup] : null}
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
          <Drawer
            open={(layout.sidebarOpen || shown.sidebarOpen) && !dockAgents}
            hidden={!shown.sidebarOpen}
            onClose={() => setSidebarOpen(false)}>
            <PageLayers page={layout.sidebarOpen ? activeActivity : null} shown={sidebarShown}>{sidebarPage}</PageLayers>
          </Drawer>
        )}
      </View>
      {/* Above the keyboard when it is up, else above the activity bar. Keyed: a swap keeps both mounted. */}
      {keyboard > 0 ? [activityRow, keysBar] : [keysBar, activityRow]}
    </View>
  );

  return (
    <BRKeyGate active={keysGated} style={styles.root}>
      <View
        style={[styles.root, {backgroundColor: tokens.bg}]}
        focusable
        onKeyDown={onHardwareKey}
      >
        <WorkbenchFrame
          beside={landscape ? (
            <>
              {activityPart}
              <PageLayers page={activeActivity} shown={sidebarShown} beside={{ open: layout.sidebarOpen }}>{sidebarPage}</PageLayers>
            </>
          ) : null}>
          {mainColumn}
        </WorkbenchFrame>
        {closeQuestion}
        <WorkbenchMenu anchor={menuTray.anchor} onClose={menuTray.close} commands={menuCommands} />

        <QuickAccess
          folderId={workspaceUri ? getWorkspaceIdentity()?.id : undefined}
          walk={walkFolder}
          editorLines={editorLines}
          keys={bindings}
          onOpenFile={(file, at, column) => {
            hideKeyboard();
            const select = at && column && column > 1 ? { startLine: at, startColumn: column, endLine: at, endColumn: column } : undefined;
            void loadFile(file, at, undefined, select);
          }}
          onFileGone={(file) => setStatus(`File not found: ${file.path}`)}
          onRun={(id) => void executeCommand(id)}
          onSearchText={(text) => {
            if (text) {
              search.onQuery(text);
              search.onRun();
            }
            setActiveActivity('search');
            setSidebarOpen(true);
          }}
          onOpenSymbol={(hit) => {
            hideKeyboard();
            void commands.openSymbol(hit);
          }}
          onGotoLine={(at, column) => {
            if (column > 1) {
              monaco.current?.setSelection({ startLine: at, startColumn: column, endLine: at, endColumn: column }, true);
            } else {
              monaco.current?.goto(at);
            }
          }}
        />
        <QuickInput />
        <ExtensionProgress />
        <ExtensionRequests />

        <NameDialog
          kind={nameKind}
          value={nameValue}
          onValue={setNameValue}
          onClose={() => setNameKind(null)}
          onOk={() => void runNamed()}
        />

        <ConfirmDialog {...deleteDialogProps} />
        <AgentWorkBridge
          agents={agentGroups.map((g) => ({ id: g.extensionId, name: g.name }))}
          sessions={sessions}
          shownKey={shownKey}
          onOpenSession={openAgentSession}
          onShowAgents={showAgentList}
          onUncover={uncover}
          onSessionClosed={() => setLanding(false)}
          killed={killNotice}
          onKilledClose={() => setKillNotice(false)}
          onDeviceCheck={() => setDeviceCheckOpen(true)}
        />
        <ScriptQuestion page={askPage?.page ?? null} onClose={() => setAskPage(null)} onAllowed={() => askPage && void showInBrowser(askPage.page, askPage.uri)} />

        <DeviceCheck
          hold={killNotice}
          forceOpen={deviceCheckOpen}
          onClose={() => {
            setDeviceCheckOpen(false);
            setLaunchCardsDone(true);
          }}
        />
        <UpdateDialog autoReady={launchCardsDone && !killNotice} />
        <SettingsView {...settings.settingsProps} onCommand={(id, args) => void executeCommand(id, args)} />
        <LicensesDialog {...settings.licensesProps} />
        <StatusItemsDialog visible={statusItemsOpen} onClose={() => setStatusItemsOpen(false)} />
        <VsixDialog {...commands.vsixProps} />
        <TaskDialog {...commands.taskProps} />
        <CodeActionsDialog {...commands.codeActionProps} />

        <HoverOverlay {...commands.hoverProps} />
        <HintLayer onCommand={(id, args) => void executeCommand(id, args)} />
        {/* Clear of the extra keys and the row of page buttons. */}
        <PhysicalKeyboardCard area={{ bottom: (barShown ? EXTRA_KEYS_HEIGHT : 0) + (landscape ? 0 : ACTIVITY_BAR_SIZE) }} />
        <BubbleLayer />
        {moreOpen ? <MoreSheet onClose={() => setMoreOpen(false)} onCustomize={() => setCustomizeOpen(true)} /> : null}
        {customizeOpen ? <CustomizeKeys onClose={() => setCustomizeOpen(false)} onOpenSettings={openLayoutSetting} /> : null}
        {held ? <PreviewShield /> : null}
      </View>
    </BRKeyGate>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  mainCol: { flex: 1, minWidth: 0 },
  centralRow: { flex: 1, flexDirection: 'row' },
  agentsDock: { width: AGENTS_DOCK_WIDTH },
});
