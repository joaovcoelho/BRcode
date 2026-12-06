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
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createFileService } from '../services/HeadlessHost';
import { SyncConflictToast, SyncStatus } from './SyncStatus';
import { StatusEntries } from './StatusEntries';
import { useWorkspaceStore } from '../services/workspaceStore';
import type { FileEntry } from '../services/vscode-types';
import {
  SAVE_FILE_COMMAND_ID,
  bindCommand,
  executeCommand,
  listCommands,
  setSaveBridge,
} from '../host/commands';
import { list, read, type FileEntryDTO } from '../host/files';
import { getMirrorStatus, subscribeMirror, syncWorkspace } from '../host/mirror';
import { searchFiles } from '../host/search';
import {
  closeFolder as unpublishFolder,
  getWorkspaceIdentity,
  openFolder as publishFolder,
  resumeFolder,
  toFileUri,
} from '../host/workspace';
import { isUntitled, openUntitled, saveActive } from '../host/workingCopy';
import { getConfiguration, updateConfiguration } from '../host/configuration';
import {
  contributedLanguage,
  installExtension,
  customEditorPatterns,
} from '../host/extensions';
import { setMarketplaceConsent } from '../host/marketplace';
import { ExtensionsView, confirmCode } from './ExtensionsView';
import { RestartExtHostAction, WebviewViewsPane } from './WebviewViewsPane';
import {
  createWebview,
  customEditorHtml,
  disposeWebview,
  matchesCustomEditor,
  type WebviewDTO,
} from '../host/webview';
import {
  continueDebug,
  getBreakpoints,
  getStopped,
  launch as launchDebug,
  stopDebug,
  subscribeDebug,
  toggleBreakpoint,
} from '../host/debug';
import { openInBrowser } from '../host/browserLink';
import {
  EXT_HOST_STATUS_COMMAND_ID,
  RESTART_EXT_HOST_COMMAND_ID,
  RESTRICT_WORKSPACE_COMMAND_ID,
  TRUST_WORKSPACE_COMMAND_ID,
  describeExtHostStatus,
  getExtHostStatus,
  restartExtHost,
  setWorkspaceTrust,
  startExtHost,
  stopExtHost,
  syncExtHostDocument,
} from '../host/extHost';
import { publishDirty, publishEditor, publishSaved, watchEditorTabs } from '../host/editors';
import { setEditorBridge } from '../services/editorBridge';
import { OPEN_FILE_COMMAND_ID, SHOW_EXTENSION_VIEWS_COMMAND_ID, SHOW_PALETTE_COMMAND_ID } from '../host/workbench';
import { completeItems, definitionAt, hoverAt } from '../host/languageFeatures';
import {
  listMarkers,
  markersAvailable,
  subscribeMarkers,
} from '../host/markers';
import {
  diff as scmDiff,
  getScmState,
  initScm,
  refreshScm,
  subscribeScm,
  type ScmChangeDTO,
  type ScmStateDTO,
} from '../host/scm';
import { lastRunError, runActive } from '../host/run';
import {
  lastTaskError,
  listTasks,
  runTask,
  type TaskDTO,
} from '../host/tasks';
import {
  lastTestingError,
  listTests,
  runTest,
  type TestItemDTO,
} from '../host/testing';
import { clipboard, moveTaskToBack } from '../host/app';
import { DeviceCheck, deviceCheckWillAutoOpen } from './DeviceCheck';
import { UpdateDialog } from './UpdateDialog';
import { checkForUpdates } from '../host/updates';
import { LicensesView } from './LicensesView';
import { baseStat, flushHotExit, loadHotExit, scheduleHotExit, staleUris } from '../host/hotExit';
import {
  chordFromNativeEvent,
  commandIdForKey,
  DEFAULT_KEYBINDINGS,
  mergeKeybindings,
  parseKeybindings,
  type Keybinding,
} from '../host/keybindings';
import { chromeTokens, COLOR_THEME_IDS, DEFAULT_COLOR_THEME } from '../host/themes';
import {
  clearOutput,
  getOutput,
  outputAvailable,
  subscribeOutput,
} from '../host/output';
import type { CodeActionDTO, MarkerDTO, SaveAck } from './monaco/protocol';
import { finishCodeActions, presentCodeActions } from './codeActions';
import { filterFiles } from './commands';
import { HoverOverlay } from './hover';
import { ExtHostWebView, ExtWebView } from './ExtWebView';
import { disposeExtWebviewPanel, listWebviewPanels, subscribeExtWebviews } from '../host/extWebviews';
import { EmptyWorkspace } from './EmptyWorkspace';
import {
  createNamed,
  editorTab,
  explorerRootUri,
  formatFileError,
  listExplorerRoot,
} from './explorer';
import { ActivityBar } from './ActivityBar';
import { ExplorerActions, FileTree } from './FileTree';
import { Icon } from './Icon';
import { languageLabel, languageOf } from './languageOf';
import {
  ACTIVITY_LABEL,
  DEFAULT_PANEL_FRACTION,
  DEFAULT_PANEL_HEIGHT,
  TERM_CHROME_HEIGHT,
  WRAP_DEFAULT_ON,
  type ActivityId,
  backTarget,
  clampPanelHeight,
  dismissSidebarAfterPick,
  openExplorer,
  titleFor,
  toLayoutDTO,
  useKeyboardInset,
  STATUS_BAR_HEIGHT,
} from './layout';
import { useLayoutMode } from './layout/policy';
import { Drawer } from './overlays/Drawer';
import { Palette } from './overlays/Palette';
import { useExtensionFocus } from '../services/extensionFocus';
import { ExtensionProgress, ExtensionRequests, QuickInput } from './overlays/QuickInput';
import { CardModal, onEscapeKey } from './overlays/CardModal';
import { SafeModal } from './overlays/SafeModal';
import { MonacoEditor, type MonacoHandle } from './MonacoEditor';
import { WelcomeEditor } from './WelcomeEditor';
import { ScmView, nameOf } from './ScmView';
import { ExtraKeys, terminalKeyBytes } from './ExtraKeys';
import { useEditorTabs, useHotExit } from './useEditorTabs';
import { PanelHost, toggleTerminalPanel, type PanelTabId } from './panelHost';
import { MAX_SEARCH_HITS, type SearchHit } from './searchHits';
import {
  PROBE_LABEL,
  createTermBind,
  formatPtyEvent,
  nativeTerminal,
  onPanelMetrics,
  openTerm,
  ptySize,
  restartTerm,
  startPump,
  submitTerm,
  attachTerm,
  commandEndSync,
  createScreen,
  feedScreen,
  screenText,
  type TermMode,
} from './terminal';
import { write as ptyWrite } from '../host/pty';

type NameKind = 'new' | 'file' | 'folder' | 'rename' | 'copy' | 'goto' | null;
const NAME_TITLE: Record<Exclude<NameKind, null>, string> = {
  new: 'New file',
  file: 'New file',
  folder: 'New folder',
  rename: 'Rename',
  copy: 'Copy as',
  goto: 'Go to Line',
};
const DEBUG_UNAVAILABLE = 'Debug unavailable · no session';
const STATUS_TOAST_MS = 4000;
// Palette commands that run the Monaco action of the same id, so extension providers answer them.
const EDITOR_ACTIONS = ['editor.action.formatDocument', 'editor.action.rename'];
const MIN_FONT = 10;
const MAX_FONT = 22;

function editorFontFromConfig(): number {
  try {
    const size = getConfiguration('editor.fontSize');
    if (typeof size !== 'number' || !Number.isFinite(size)) {
      return 14;
    }
    return Math.min(MAX_FONT, Math.max(MIN_FONT, Math.round(size)));
  } catch {
    return 14;
  }
}

function themeFromConfig(): string {
  try {
    const id = getConfiguration('workbench.colorTheme');
    return typeof id === 'string' && id ? id : DEFAULT_COLOR_THEME;
  } catch {
    return DEFAULT_COLOR_THEME;
  }
}

export function EditorShell() {
  const monaco = useRef<MonacoHandle>(null);
  const dispatchRef = useRef<(id: string) => unknown>(() => {});
  const loadFileRef = useRef<(entry: { uri: string; name: string }, line?: number) => Promise<void>>(async () => {});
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
  const [status, setStatus] = useState('');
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
  const [markers, setMarkers] = useState<MarkerDTO[]>([]);
  const [markersOk, setMarkersOk] = useState(true);
  const [outputName, setOutputName] = useState('');
  const [outputText, setOutputText] = useState('');
  const [outputOk, setOutputOk] = useState(true);
  const [termCmd, setTermCmd] = useState('');
  const [termLog, setTermLog] = useState('');
  const [termMode, setTermMode] = useState<TermMode>('idle');
  const [termSessionId, setTermSessionId] = useState<string | null>(null);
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

  const term = useRef(createTermBind());
  const termScreen = useRef(createScreen());
  const onCommandEnd = useRef(commandEndSync());
  const runAfterSave = useRef<string | null>(null);
  const appendTerm = useCallback((text: string) => {
    feedScreen(termScreen.current, text, onCommandEnd.current, url => void openInBrowser(url).catch(() => {}));
    setTermLog(screenText(termScreen.current));
  }, []);
  const [termFocused, setTermFocused] = useState(false);
  const [ctrlArmed, setCtrlArmed] = useState(false);
  const termBytes = (bytes: string) => {
    const session = term.current.session;
    if (term.current.mode === 'pty' && session) {
      void ptyWrite(session.id, bytes).catch(() => {});
    }
  };
  const syncTermChrome = () => {
    setTermMode(term.current.mode);
    setTermSessionId(term.current.session?.id ?? null);
    if (term.current.mode === 'probe') {
      setStatus(PROBE_LABEL);
    }
  };
  const [nameKind, setNameKind] = useState<NameKind>(null);
  const [nameValue, setNameValue] = useState('');
  const [lang, setLang] = useState('plaintext');
  const [bootDone, setBootDone] = useState(false);
  const tabs = useEditorTabs((s) => s.tabs);
  const dirtyBuffers = useEditorTabs((s) => s.dirty);
  const stale = useEditorTabs((s) => s.stale);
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
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchCase, setSearchCase] = useState(false);
  const [searchHits, setSearchHits] = useState<Array<SearchHit>>([]);
  const [searchNote, setSearchNote] = useState('');
  const [vsixOpen, setVsixOpen] = useState(false);
  const [vsixPath, setVsixPath] = useState('');
  const [vsixError, setVsixError] = useState('');
  const [bindings, setBindings] = useState<Keybinding[]>(DEFAULT_KEYBINDINGS);
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;
  const [wrapOn, setWrapOn] = useState(WRAP_DEFAULT_ON);
  const [selectedDirUri, setSelectedDirUri] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(editorFontFromConfig);
  const [themeId, setThemeId] = useState(themeFromConfig);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deviceCheckOpen, setDeviceCheckOpen] = useState(false);
  const [launchCardsDone, setLaunchCardsDone] = useState(() => !deviceCheckWillAutoOpen());
  useEffect(() => {
    void checkForUpdates({manual: false});
  }, []);
  const [licensesOpen, setLicensesOpen] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskChoices, setTaskChoices] = useState<TaskDTO[]>([]);
  const [codeActionChoices, setCodeActionChoices] = useState<CodeActionDTO[]>([]);
  const [tests, setTests] = useState<TestItemDTO[]>([]);
  const [testError, setTestError] = useState<string | undefined>();
  const [testOutcomes, setTestOutcomes] = useState<{[id: string]: string}>({});
  const [hover, setHover] = useState<string | null>(null);
  const [scm, setScm] = useState<ScmStateDTO>(getScmState());
  // Transient "<file> (Diff)" tab over the buffer editor (U5); Back closes it.
  const [diffName, setDiffName] = useState<string | null>(null);
  const [debugStopped, setDebugStopped] = useState(getStopped());
  const [debugNote, setDebugNote] = useState(DEBUG_UNAVAILABLE);
  const [breakLines, setBreakLines] = useState<number[]>([]);
  const [activeWebview, setActiveWebview] = useState<WebviewDTO | null>(null);
  const [webviewPanels, setWebviewPanels] = useState(listWebviewPanels);
  const [extPanelHandle, setExtPanelHandle] = useState<string | null>(null);
  const knownPanels = useRef(new Set<string>());
  useEffect(
    () =>
      subscribeExtWebviews(() => {
        const next = listWebviewPanels();
        setWebviewPanels(next);
        // A new panel takes focus, as reveal does on desktop; a closed one gives it back.
        const fresh = next.find(p => !knownPanels.current.has(p.handle));
        knownPanels.current = new Set(next.map(p => p.handle));
        setExtPanelHandle(cur => (fresh ? fresh.handle : cur && knownPanels.current.has(cur) ? cur : null));
      }),
    [],
  );
  const lineRef = useRef(1);
  const colRef = useRef(1);
  const selectedUriRef = useRef(selectedUri);
  const langRef = useRef(lang);
  lineRef.current = line;
  colRef.current = col;
  selectedUriRef.current = selectedUri;
  langRef.current = lang;
  // The tab Monaco shows; the extension host sees no editor for the welcome page, a webview or a diff.
  const activeTextUri = selectedUri && !activeWebview && !extPanelHandle && !diffName ? selectedUri : null;
  const activeTextRef = useRef(activeTextUri);
  activeTextRef.current = activeTextUri;
  const saveWaiter = useRef<((ok: boolean) => void) | null>(null);
  const onSaveRef = useRef<() => boolean>(() => false);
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

  // Status messages are transient toasts under the title bar.
  useEffect(() => {
    if (!status) {
      return;
    }
    const timer = setTimeout(() => setStatus(''), STATUS_TOAST_MS);
    return () => clearTimeout(timer);
  }, [status]);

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
    if (!workspaceUri) {
      setBindings(DEFAULT_KEYBINDINGS);
      return;
    }
    const identity = getWorkspaceIdentity();
    const root = identity?.posixRoot?.replace(/\/$/, '');
    if (!root) {
      return;
    }
    void read(`${root}/.vscode/keybindings.json`)
      .then(({text}) => {
        setBindings(mergeKeybindings(DEFAULT_KEYBINDINGS, parseKeybindings(text)));
      })
      .catch(() => {
        setBindings(DEFAULT_KEYBINDINGS);
      });
  }, [workspaceUri]);

  const overlayOpen =
    paletteOpen || quickOpen || menuOpen || !!nameKind || settingsOpen || vsixOpen || taskOpen || codeActionChoices.length > 0 || !!hover || licensesOpen;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Overlays are Modals: Android routes Back to their onRequestClose. The drawer is a plain view.
      switch (backTarget({ overlay: overlayOpen, drawer: sidebarOpen, diff: diffName !== null, panel: panelOpen })) {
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
          // Buffers are already in hot exit; never finish the activity.
          void flushHotExit();
          moveTaskToBack();
          break;
      }
      return true;
    });
    return () => sub.remove();
  }, [overlayOpen, sidebarOpen, panelOpen, diffName]);

  useEffect(() => {
    if (!panelOpen || panelTab !== 'terminal' || term.current.mode !== 'idle') {
      return;
    }
    void (async () => {
      try {
        // Latest height via the ref: a drag must not re-run this effect and race a second spawn.
        const rows = panelDrag.current.height - TERM_CHROME_HEIGHT;
        const note = await openTerm(term.current, ptySize(width, rows));
        if (note) {
          appendTerm(note);
        }
        syncTermChrome();
      } catch (err) {
        appendTerm(`${err instanceof Error ? err.message : String(err)}\n${PROBE_LABEL}\n`);
        syncTermChrome();
      }
    })();
  }, [panelOpen, panelTab, workspaceUri, width, appendTerm]);

  useEffect(() => {
    if (!panelOpen || panelTab !== 'terminal' || termMode !== 'pty' || !termSessionId) {
      return;
    }
    return startPump(term.current, (event) => {
      appendTerm(formatPtyEvent(event));
      if (event.type === 'exit') {
        onCommandEnd.current();
      }
      setTermMode(term.current.mode);
      setTermSessionId(term.current.session?.id ?? null);
    });
  }, [panelOpen, panelTab, termMode, termSessionId, appendTerm]);

  useEffect(() => {
    if (!panelOpen || panelTab !== 'terminal') {
      return;
    }
    // Debounced: a drag fires many heights and the native resizes can land out of order.
    const timer = setTimeout(() => {
      void onPanelMetrics(term.current, width, panelHeight - TERM_CHROME_HEIGHT);
    }, 150);
    return () => clearTimeout(timer);
  }, [panelOpen, panelTab, width, panelHeight]);

  const pullMarkers = useCallback(() => {
    setMarkersOk(markersAvailable());
    setMarkers(listMarkers());
  }, []);

  const pullOutput = useCallback(() => {
    setOutputOk(outputAvailable());
    const next = getOutput();
    setOutputName(next.name);
    setOutputText(next.text);
  }, []);

  useEffect(() => {
    pullMarkers();
    return subscribeMarkers(pullMarkers);
  }, [pullMarkers]);

  useEffect(() => {
    pullOutput();
    return subscribeOutput(pullOutput);
  }, [pullOutput]);

  const pullScm = useCallback(() => {
    setScm(getScmState());
  }, []);

  useEffect(() => subscribeScm(pullScm), [pullScm]);

  useEffect(() => {
    if (activeActivity === 'scm' && workspaceUri) {
      void refreshScm();
    }
  }, [activeActivity, workspaceUri]);

  const pullDebug = useCallback(() => {
    setDebugStopped(getStopped());
    if (selectedUriRef.current) {
      const lines = getBreakpoints(selectedUriRef.current);
      setBreakLines(lines);
      monaco.current?.breakpoints(lines);
    }
  }, []);

  useEffect(() => subscribeDebug(pullDebug), [pullDebug]);

  useEffect(() => {
    monaco.current?.font(fontSize);
  }, [fontSize]);

  // Only the open file's markers: Problems lists them all. Extension hosts report file:// mirror uris.
  // ponytail: toFileUri does not percent-encode, so names needing it (spaces) miss their markers.
  useEffect(() => {
    monaco.current?.diagnostics(selectedUri ? listMarkers(toFileUri(selectedUri)) : []);
  }, [markers, selectedUri]);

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
    const changed = saved ? await staleUris(saved.dirty) : [];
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
    setExtPanelHandle(null);
    setDiffName(null); // the page drops its diff on the next load
    try {
      const buffered = editorTabs().dirty[entry.uri];
      const loaded = buffered ?? (await read(entry.uri));
      if (!buffered) {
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

  const closeDiff = () => {
    setDiffName(null);
    monaco.current?.closeDiff();
  };

  const openDiff = async (change: ScmChangeDTO) => {
    setExtPanelHandle(null);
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

  const closeTab = (uri: string) => {
    if (activeWebview) {
      disposeWebview(activeWebview.id);
      setActiveWebview(null);
    }
    const next = tabs.filter((t) => t.uri !== uri);
    editorTabs().close(uri);
    if (selectedUri !== uri) {
      return;
    }
    const fallback = next[next.length - 1];
    if (fallback) {
      void loadFile(fallback);
      return;
    }
    setSelectedUri(null);
    setLang('plaintext');
    setDirty(false);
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
    setSaveArmed(true);
    monaco.current?.requestSave();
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
    if (!selectedUri) {
      return false;
    }
    const uri = selectedUri;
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
        editorTabs().saved(uri);
        monaco.current?.saved(ack);
        const tab = editorTabs().tabs.find((t) => t.uri === uri);
        if (tab && selectedUriRef.current === uri) {
          void loadFile(tab);
        }
      } else {
        editorTabs().saveDone(uri, text, before, await baseStat(uri));
        monaco.current?.saved(ack);
        publishSaved(uri);
        setStatus('Saved');
        if (runNext) {
          void onRunActive(uri);
        }
        saved = true;
      }
      if (workspaceUri) {
        await refresh(workspaceUri);
      }
      void refreshScm();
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
          setSaveArmed(true);
          monaco.current?.requestSave();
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

  const runTerm = async () => {
    const cmd = termCmd;
    setTermCmd('');
    try {
      const extra = await submitTerm(term.current, cmd, {
        size: ptySize(width, panelHeight - TERM_CHROME_HEIGHT),
        probe: (probeCmd) => files().runCommand(probeCmd),
      });
      if (extra) {
        appendTerm(extra);
      }
      syncTermChrome();
      setError(null);
    } catch (err) {
      appendTerm(`${err instanceof Error ? err.message : String(err)}\n`);
      syncTermChrome();
    }
  };

  // Sticky Ctrl: the next letter typed into the terminal input becomes a control byte.
  const onTermCmd = (next: string) => {
    if (ctrlArmed && next.length === termCmd.length + 1 && next.startsWith(termCmd)) {
      setCtrlArmed(false);
      termBytes(terminalKeyBytes(next.slice(-1), true));
      return;
    }
    setTermCmd(next);
  };

  const onTermKey = (key: string) => {
    if (key === 'Ctrl') {
      setCtrlArmed((on) => !on);
    } else if (key === 'Tab') {
      // ponytail: line-mode input; Tab hands the typed prefix to the shell for completion.
      termBytes(`${termCmd}\t`);
      setTermCmd('');
    } else if (key.length === 1) {
      setTermCmd((cmd) => cmd + key);
    } else {
      termBytes(terminalKeyBytes(key));
    }
  };

  // Native view: keys go straight to the PTY; sticky Ctrl is applied by the view (ctrlArmed).
  const onNativeTermKey = (key: string) => {
    if (key === 'Ctrl') {
      setCtrlArmed((on) => !on);
    } else {
      termBytes(terminalKeyBytes(key));
    }
  };
  const termNativeId = termSessionId && nativeTerminal() ? termSessionId : null;

  const onRestartTerm = async () => {
    try {
      const note = await restartTerm(term.current, ptySize(width, panelHeight - TERM_CHROME_HEIGHT));
      termScreen.current = createScreen();
      appendTerm(note);
      syncTermChrome();
    } catch (err) {
      termScreen.current = createScreen();
      appendTerm(err instanceof Error ? err.message : String(err));
      syncTermChrome();
    }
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

  const runSearch = async () => {
    if (!workspaceUri) {
      return;
    }
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits([]);
      setSearchNote('');
      return;
    }
    try {
      const hits = await searchFiles({
        pattern: q,
        isRegex: searchRegex,
        isCaseSensitive: searchCase,
        maxResults: MAX_SEARCH_HITS,
      });
      setSearchHits(
        hits.map((hit) => ({
          uri: hit.uri,
          name: hit.name,
          line: hit.line,
          preview: hit.preview,
        })),
      );
      setSearchNote(hits.length ? `${hits.length} hits` : 'No hits');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const bumpFont = (delta: number) => {
    const next = Math.min(MAX_FONT, Math.max(MIN_FONT, fontSize + delta));
    setFontSize(next);
    monaco.current?.font(next);
    void updateConfiguration('editor.fontSize', next, 'user').catch((err: unknown) => {
      setSettingsError(err instanceof Error ? err.message : String(err));
    });
  };

  const startWorkspaceTask = async (id: string) => {
    setTaskOpen(false);
    const session = await runTask(id);
    if (!session) {
      setError(lastTaskError() || 'No tasks');
      return;
    }
    attachTerm(term.current, session);
    syncTermChrome();
    setPanelOpen(true);
    setPanelTab('terminal');
    void onPanelMetrics(term.current, width, panelHeight - TERM_CHROME_HEIGHT);
  };

  const onRunTask = async () => {
    const rows = await listTasks();
    const err = lastTaskError();
    if (err) {
      setError(err);
      return;
    }
    if (rows.length === 0) {
      setStatus('No tasks');
      return;
    }
    if (rows.length === 1) {
      await startWorkspaceTask(rows[0].id);
      return;
    }
    setTaskChoices(rows);
    setTaskOpen(true);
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
      setSaveArmed(true);
      monaco.current?.requestSave();
      return;
    }
    const session = await runActive(uri ?? undefined);
    if (!session) {
      setPanelOpen(true);
      setPanelTab('terminal');
      setStatus(lastRunError() || 'nothing to run');
      return;
    }
    attachTerm(term.current, session);
    syncTermChrome();
    setPanelOpen(true);
    setPanelTab('terminal');
    void onPanelMetrics(term.current, width, panelHeight - TERM_CHROME_HEIGHT);
  };

  const refreshTests = async () => {
    const items = await listTests();
    setTests(items);
    setTestError(lastTestingError());
    return items;
  };

  const onRunOneTest = async (id: string) => {
    const outcome = await runTest(id);
    if (outcome) {
      setTestOutcomes((prev) => ({...prev, [id]: outcome}));
    } else {
      setTestError(lastTestingError());
    }
  };

  const applyTheme = async (id: string) => {
    try {
      await updateConfiguration('workbench.colorTheme', id, 'user');
      setThemeId(id);
      setSettingsError('');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : String(err));
    }
  };

  const closePalette = () => {
    setPaletteOpen(false);
    setPaletteQuery('');
  };
  const closeQuickOpen = () => {
    setQuickOpen(false);
    setQuickQuery('');
  };

  const showHover = async (): Promise<string> => {
    const text = await hoverAt({line: lineRef.current, column: colRef.current, uri: selectedUriRef.current ?? undefined});
    if (text) {
      setHover(text);
    } else {
      setStatus('No hover');
    }
    return text;
  };

  const showCodeActions = async (only: 'quickfix' | 'refactor'): Promise<void> => {
    presentCodeActions((await monaco.current?.codeActions(only)) ?? [], setCodeActionChoices, setStatus);
  };

  const closeCodeActions = (picked?: CodeActionDTO) => {
    void finishCodeActions(codeActionChoices, picked, selectedUriRef.current ?? undefined);
    setCodeActionChoices([]);
  };

  const revealDefinition = async (): Promise<void> => {
    const loc = await definitionAt({line: lineRef.current, column: colRef.current, uri: selectedUriRef.current ?? undefined});
    if (!loc) {
      setStatus('No definition');
      return;
    }
    const uri = loc.uri;
    if (uri && uri !== selectedUriRef.current) {
      const name = uri.split('/').pop() ?? uri;
      await loadFile({uri, name}, loc.line);
      return;
    }
    monaco.current?.goto(loc.line);
  };

  const startDebug = async () => {
    const identity = getWorkspaceIdentity();
    setPanelOpen(true);
    setPanelTab('debug');
    if (!identity) {
      setDebugNote('Debug unavailable · no workspace');
      setStatus('Debug unavailable');
      return undefined;
    }
    const program = selectedUriRef.current ?? undefined;
    const result = await launchDebug({
      type: 'fixture',
      request: 'launch',
      program,
      cwd: identity.posixRoot,
    });
    if (!result) {
      setDebugNote('Debug unavailable · launch failed');
      setStatus('Launch failed');
      return undefined;
    }
    setDebugNote(DEBUG_UNAVAILABLE);
    if (result.uri && result.uri !== selectedUriRef.current) {
      const name = result.uri.split('/').pop() ?? result.uri;
      await loadFile({uri: result.uri, name}, result.line);
    } else {
      monaco.current?.goto(result.line);
    }
    return result;
  };

  const onToggleBreakpoint = (nextLine: number) => {
    const uri = selectedUriRef.current;
    if (!uri) {
      return;
    }
    const lines = toggleBreakpoint(uri, nextLine);
    setBreakLines(lines);
    monaco.current?.breakpoints(lines);
  };

  const dispatchCommand = (id: string) => {
    if (id === SAVE_FILE_COMMAND_ID) {
      onSave();
    } else if (id === 'workbench.action.files.newFile') {
      onNewUntitled();
    } else if (id === 'actions.find') {
      monaco.current?.find();
    } else if (id === 'editor.action.startFindReplaceAction') {
      monaco.current?.replace();
    } else if (id === 'workbench.action.gotoLine') {
      setNameKind('goto');
      setNameValue(String(line));
    } else if (id === 'workbench.action.findInFiles') {
      setActiveActivity('search');
      setSidebarOpen(true);
    } else if (id === 'workbench.action.quickOpen') {
      void openQuickOpen();
    } else if (id === 'editor.action.toggleWordWrap') {
      const next = !wrapOn;
      setWrapOn(next);
      monaco.current?.wrap(next);
    } else if (id === 'editor.action.fontZoomIn') {
      bumpFont(1);
    } else if (id === 'editor.action.fontZoomOut') {
      bumpFont(-1);
    } else if (id === 'workbench.action.terminal.toggleTerminal') {
      const next = toggleTerminalPanel(panelOpen, panelTab);
      setPanelOpen(next.open);
      setPanelTab(next.tab);
    } else if (id === 'editor.action.showHover') {
      return showHover();
    } else if (id === 'editor.action.revealDefinition') {
      return revealDefinition();
    } else if (id === 'editor.action.quickFix') {
      return showCodeActions('quickfix');
    } else if (id === 'editor.action.refactor') {
      return showCodeActions('refactor');
    } else if (EDITOR_ACTIONS.includes(id)) {
      monaco.current?.action(id);
    } else if (id === 'workbench.action.closeFolder') {
      closeFolder();
    } else if (id === 'workbench.action.closeActiveEditor') {
      if (selectedUriRef.current) {
        closeTab(selectedUriRef.current);
      }
    } else if (id === 'workbench.actions.view.problems') {
      setPanelOpen(true);
      setPanelTab('problems');
    } else if (id === 'workbench.action.output.show') {
      setPanelOpen(true);
      setPanelTab('output');
      pullOutput();
      return Promise.resolve(getOutput().text);
    } else if (id === 'workbench.action.output.clear') {
      clearOutput();
      pullOutput();
      return Promise.resolve('');
    } else if (id === 'git.refresh') {
      return refreshScm();
    } else if (id === 'git.init') {
      return initScm();
    } else if (id === 'workbench.action.debug.run') {
      return onRunActive();
    } else if (id === 'workbench.action.debug.start') {
      return startDebug();
    } else if (id === 'workbench.action.debug.continue') {
      continueDebug();
    } else if (id === 'workbench.action.debug.stop') {
      stopDebug();
    } else if (id === 'workbench.extensions.action.installVSIX') {
      setVsixError('');
      setVsixPath('');
      setVsixOpen(true);
    } else if (id === 'brcode.syncWorkspace') {
      void syncWorkspace();
    } else if (id === 'brcode.deviceCheck') {
      setDeviceCheckOpen(true);
    } else if (id === 'copyFilePath') {
      const uri = selectedUriRef.current;
      if (uri) {
        clipboard(uri);
      }
    } else if (id === 'workbench.action.tasks.runTask') {
      return onRunTask();
    } else if (id === 'workbench.view.testing') {
      setPanelOpen(true);
      setPanelTab('testing');
      return refreshTests();
    } else if (id === 'testing.refreshTests') {
      setPanelOpen(true);
      setPanelTab('testing');
      return refreshTests();
    } else if (id === 'testing.runAll') {
      setPanelOpen(true);
      setPanelTab('testing');
      return refreshTests().then(async (items) => {
        const first = items[0];
        if (first) {
          await onRunOneTest(first.id);
        }
      });
    } else if (id === RESTART_EXT_HOST_COMMAND_ID) {
      setStatus('Restarting extension host');
      return restartExtHost().then(
        (s) => setStatus(describeExtHostStatus(s)),
        (err) => setStatus(err instanceof Error ? err.message : String(err)),
      );
    } else if (id === EXT_HOST_STATUS_COMMAND_ID) {
      setStatus(describeExtHostStatus(getExtHostStatus()));
    } else if (id === TRUST_WORKSPACE_COMMAND_ID || id === RESTRICT_WORKSPACE_COMMAND_ID) {
      return setWorkspaceTrust(id === TRUST_WORKSPACE_COMMAND_ID).then(
        (s) => setStatus(describeExtHostStatus(s)),
        (err) => setStatus(err instanceof Error ? err.message : String(err)),
      );
    } else if (id === 'brcode.marketplace.allowNetwork' || id === 'brcode.marketplace.stayOffline') {
      // The effect below re-binds every listed command to dispatchCommand, replacing the host handler.
      return setMarketplaceConsent(id === 'brcode.marketplace.allowNetwork' ? 'allow' : 'deny');
    } else if (id === 'workbench.action.openSettings' || id === 'workbench.action.selectTheme') {
      setSettingsError('');
      setSettingsOpen(true);
    }
  };
  dispatchRef.current = dispatchCommand;
  loadFileRef.current = loadFile;

  useEffect(() => {
    setSaveBridge(async () => {
      dispatchRef.current(SAVE_FILE_COMMAND_ID);
    });
    for (const cmd of listCommands()) {
      if (cmd.id === SAVE_FILE_COMMAND_ID) {
        continue;
      }
      bindCommand(cmd.id, async () => {
        return dispatchRef.current(cmd.id);
      });
    }
    // Not in the palette: only the extension host calls these (src/host/workbench.ts).
    bindCommand(OPEN_FILE_COMMAND_ID, async ([uri, line]) => {
      const name = decodeURIComponent(String(uri).split('/').pop() ?? '');
      await loadFileRef.current({ uri: String(uri), name }, Number(line) || undefined);
    });
    bindCommand(SHOW_EXTENSION_VIEWS_COMMAND_ID, async () => {
      setActiveActivity('webviews');
      setSidebarOpen(true);
    });
    bindCommand(SHOW_PALETTE_COMMAND_ID, async () => {
      setPaletteQuery('');
      setPaletteOpen(true);
    });
    return () => {
      setSaveBridge(null);
    };
  }, []);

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

  const onHardwareKey = (event: {
    nativeEvent: {
      key?: string;
      ctrlKey?: boolean;
      metaKey?: boolean;
      altKey?: boolean;
      shiftKey?: boolean;
    };
  }) => {
    const chord = chordFromNativeEvent(event.nativeEvent);
    if (!chord) {
      return;
    }
    const id = commandIdForKey(chord, bindingsRef.current);
    if (id) {
      void executeCommand(id);
    }
  };

  const installVsixFromOverlay = async () => {
    const path = vsixPath.trim();
    if (!path) {
      setVsixError('path required');
      return;
    }
    try {
      await installExtension(path, confirmCode);
      setVsixOpen(false);
      setVsixError('');
    } catch (err) {
      setVsixError(err instanceof Error ? err.message : String(err));
    }
  };

  const tokens = chromeTokens(themeId);

  if (!bootDone) {
    return <View style={[styles.root, {backgroundColor: tokens.bg}]} />;
  }

  if (!workspaceUri) {
    return (
      <View style={[styles.root, {backgroundColor: tokens.bg}]}>
        {error ? <Text style={styles.err}>{error}</Text> : null}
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
  const panelSize = layout.panelOpen ? { height: panelHeight } : styles.panelShut;

  const titlePart = (
    <View testID="part-title" style={[styles.toolbar, {backgroundColor: tokens.bg}]}>
      <Pressable
        onPress={() => {
          const next = openExplorer(layout);
          setActiveActivity(next.activeActivity);
          setSidebarOpen(next.sidebarOpen);
        }}
        style={styles.iconBtn}
        accessibilityLabel="Files"
      >
        <Icon name="menu" />
      </Pressable>
      <Text testID="title-text" style={styles.title} numberOfLines={1} ellipsizeMode="head">
        {titleFor(
          getWorkspaceIdentity()?.folders[0]?.name,
          selectedUri && selectedName ? { name: selectedName, dirty } : null,
        )}
      </Text>
      <Pressable
        onPress={() => {
          setPaletteQuery('');
          setPaletteOpen(true);
        }}
        style={styles.iconBtn}
        accessibilityLabel="Command palette"
      >
        <Icon name="keyboard" />
      </Pressable>
      <Pressable
        testID="run-active"
        onPress={() => void onRunActive()}
        style={styles.iconBtn}
        accessibilityLabel="Run"
      >
        <Icon name="play" />
      </Pressable>
      {debugStopped ? (
        <>
          <Pressable
            onPress={() => continueDebug()}
            style={styles.iconBtn}
            accessibilityLabel="Continue"
          >
            <Icon name="debug-continue" />
          </Pressable>
          <Pressable
            onPress={() => stopDebug()}
            style={styles.iconBtn}
            accessibilityLabel="Stop"
          >
            <Icon name="debug-stop" />
          </Pressable>
        </>
      ) : null}
      <Pressable
        onPress={() => {
          const next = toggleTerminalPanel(panelOpen, panelTab);
          setPanelOpen(next.open);
          setPanelTab(next.tab);
        }}
        style={styles.iconBtn}
        accessibilityLabel="Terminal"
      >
        <Icon name="terminal" />
      </Pressable>
      <Pressable onPress={() => setMenuOpen(true)} style={styles.iconBtn} accessibilityLabel="Menu">
        <Icon name="kebab-vertical" />
      </Pressable>
    </View>
  );

  const editorPart = (
    <View testID="part-editor" style={styles.editorCol}>
      {tabs.length || diffName || webviewPanels.length ? (
        <ScrollView horizontal style={[styles.tabBar, {backgroundColor: tokens.sidebar}]} contentContainerStyle={styles.tabRow}>
          {/* First, so the transient tab is on screen however many tabs are open. */}
          {diffName ? (
            <View style={[styles.tab, styles.tabActive]}>
              <Text style={[styles.tabLabel, styles.tabHit]} numberOfLines={1}>
                {diffName}
              </Text>
              <Pressable onPress={closeDiff} accessibilityLabel={`Close ${diffName}`} style={styles.tabClose}>
                <Icon name="close" size={16} color="#888888" />
              </Pressable>
            </View>
          ) : null}
          {webviewPanels.map((p) => (
            <View key={p.handle} style={[styles.tab, p.handle === extPanelHandle && styles.tabActive]}>
              <Pressable onPress={() => setExtPanelHandle(p.handle)} style={styles.tabHit}>
                <Text style={styles.tabLabel} numberOfLines={1}>
                  {p.title}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => disposeExtWebviewPanel(p.handle)}
                accessibilityLabel={`Close ${p.title}`}
                style={styles.tabClose}
              >
                <Icon name="close" size={16} color="#888888" />
              </Pressable>
            </View>
          ))}
          {tabs.map((tab) => (
            <View key={tab.uri} style={[styles.tab, !diffName && !extPanelHandle && tab.uri === selectedUri && styles.tabActive]}>
              <Pressable
                onPress={() => {
                  setExtPanelHandle(null);
                  onOpenFile({ ...tab, type: 'file' });
                }}
                style={styles.tabHit}
              >
                <Text style={styles.tabLabel} numberOfLines={1}>
                  {tab.name}
                  {(tab.uri === selectedUri ? dirty : !!dirtyBuffers[tab.uri]) ? ' •' : ''}
                </Text>
              </Pressable>
              <Pressable
                onPress={() =>
                  confirmIfDirty(
                    () => closeTab(tab.uri),
                    tab.uri === selectedUri ? dirty : !!dirtyBuffers[tab.uri],
                  )
                }
                accessibilityLabel={`Close ${tab.name}`}
                style={styles.tabClose}
              >
                <Icon name="close" size={16} color="#888888" />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {selectedUri && stale[selectedUri] ? (
        <View testID="stale-banner" style={styles.banner}>
          <Text style={styles.bannerText}>This file changed on disk since your unsaved edits.</Text>
          <Pressable style={styles.bannerBtn} onPress={() => void onKeepEdits(selectedUri)}>
            <Text style={styles.bannerBtnLabel}>Keep my edits</Text>
          </Pressable>
          <Pressable style={styles.bannerBtn} onPress={() => onReloadFromDisk(selectedUri)}>
            <Text style={styles.bannerBtnLabel}>Reload from disk</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.editor}>
        {extPanelHandle ? (
          <ExtHostWebView handle={extPanelHandle} />
        ) : activeWebview ? (
          <ExtWebView dto={activeWebview} />
        ) : !selectedUri && !diffName ? (
          <WelcomeEditor
            onOpenFile={() => {
              setActiveActivity('explorer');
              setSidebarOpen(true);
            }}
            onQuickOpen={() => void openQuickOpen()}
            onNewFile={onNewUntitled}
          />
        ) : (
          <MonacoEditor
            ref={monaco}
            saveArmed={saveArmed}
            onDirty={setDirty}
            onText={(text, ack) => void onText(text, ack)}
            onBufferText={(uri, text, versionId) => {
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
            onComplete={(requestId, position) => {
              void completeItems(position).then((items) => {
                monaco.current?.completions(items, requestId);
              });
            }}
            onToggleBreakpoint={onToggleBreakpoint}
            onFocusChange={setEditorFocused}
            onReady={() => {
              monaco.current?.wrap(wrapOn);
              monaco.current?.font(fontSize);
              const pending = pendingEditor.current;
              pendingEditor.current = null;
              if (pending && monaco.current) {
                pending(monaco.current);
              }
            }}
          />
        )}
      </View>
      {status ? (
        <Text testID="status-toast" style={styles.toast} numberOfLines={3}>
          {status}
        </Text>
      ) : null}
      <SyncConflictToast onOpen={(entry) => void loadFile(entry)} />
    </View>
  );

  const panelHandle = layout.panelOpen ? (
    <View
      testID="panel-resize"
      accessibilityLabel="Resize panel"
      hitSlop={{ top: 15, bottom: 15 }}
      style={styles.panelHandle}
      {...panelResponder.panHandlers}
    >
      <View style={styles.panelGrip} />
    </View>
  ) : null;

  const panelPart = (
    <View
      testID="part-panel"
      style={[styles.panel, panelSize, {backgroundColor: tokens.bg}]}
      pointerEvents={layout.panelOpen ? 'auto' : 'none'}
    >
      <PanelHost
        // The portrait drawer covers the panel: the terminal must give up the keyboard under it.
        open={layout.panelOpen && (landscape || !layout.sidebarOpen)}
        activeTab={panelTab}
        onSelectTab={setPanelTab}
        onClose={() => setPanelOpen(false)}
        termCmd={termCmd}
        termLog={termLog}
        onTermCmd={onTermCmd}
        onTermFocus={setTermFocused}
        onRun={() => void runTerm()}
        termPlaceholder={termMode === 'probe' ? PROBE_LABEL : ''}
        termNativeId={termNativeId}
        termCtrlArmed={ctrlArmed}
        onTermCtrlUsed={() => setCtrlArmed(false)}
        termCwd={term.current.session?.cwd ?? getWorkspaceIdentity()?.posixRoot ?? ''}
        showRestart={termMode === 'exited'}
        onRestart={() => void onRestartTerm()}
        markers={markers}
        markersAvailable={markersOk}
        onProblemPress={(marker) => monaco.current?.goto(marker.line)}
        outputName={outputName}
        outputText={outputText}
        outputAvailable={outputOk}
        debugText={
          debugStopped
            ? `${debugStopped.reason} · ${debugStopped.line}`
            : debugNote
        }
        tests={tests}
        testError={testError}
        testOutcomes={testOutcomes}
        onRunTest={(id) => void onRunOneTest(id)}
        onTestPress={(item) => {
          if (item.range?.line) {
            monaco.current?.goto(item.range.line);
          }
        }}
      />
    </View>
  );

  const statusPart = (
    <View testID="part-status" style={[styles.statusBar, {backgroundColor: tokens.status}]}>
      {selectedUri ? (
        <>
          <Text style={styles.statusText}>
            Ln {line}, Col {col}
          </Text>
          <Text style={styles.statusText}>{dirty ? 'Modified' : 'Saved'}</Text>
        </>
      ) : null}
      <StatusEntries alignLeft />
      <StatusEntries alignLeft={false} />
      <Text style={styles.statusText}>{wrapOn ? 'Wrap' : 'No wrap'}</Text>
      <Text style={styles.statusText}>{fontSize}px</Text>
      {selectedUri ? <Text style={styles.statusText}>{languageLabel(lang)}</Text> : null}
      {scm.branch ? <Text style={styles.statusText}>{scm.branch}</Text> : null}
      <SyncStatus />
    </View>
  );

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
    <View
      testID="part-sidebar"
      pointerEvents={landscape && !layout.sidebarOpen ? 'none' : 'auto'}
      style={[
        styles.sidebarPane,
        {backgroundColor: tokens.sidebar},
        landscape
          ? layout.sidebarOpen
            ? styles.sidebarLandscape
            : styles.sidebarShut
          : styles.sidebarPortrait,
      ]}
    >
      <View style={styles.drawerHead}>
        <Text style={styles.drawerTitle} numberOfLines={1}>
          {activeActivity === 'explorer'
            ? getWorkspaceIdentity()?.folders[0]?.name ?? ACTIVITY_LABEL.explorer
            : ACTIVITY_LABEL[activeActivity]}
        </Text>
        {activeActivity === 'explorer' ? (
          <ExplorerActions
            onNew={(kind) => {
              setNameKind(kind);
              setNameValue('');
            }}
            onRefresh={() => void reloadTree()}
            onCollapse={() => collapseExpanded()}
          />
        ) : activeActivity === 'webviews' || activeActivity === 'extensions' ? (
          <RestartExtHostAction />
        ) : null}
        <Pressable
          onPress={() => setSidebarOpen(false)}
          style={styles.iconBtn}
          accessibilityLabel="Close sidebar"
        >
          <Icon name="close" />
        </Pressable>
      </View>
      {activeActivity === 'explorer' ? (
        <ScrollView>
          <FileTree
            entries={entries}
            expanded={expanded}
            childrenByUri={childrenByUri}
            onOpenFile={onOpenFile}
            onOpenDir={(entry) => void onOpenDir(entry)}
          />
        </ScrollView>
      ) : activeActivity === 'scm' ? (
        <ScmView scm={scm} onOpenDiff={(change) => void openDiff(change)} onStatus={setStatus} />
      ) : activeActivity === 'search' ? (
        <View testID="activity-search" style={styles.placeholderBox}>
          <TextInput
            testID="search-query"
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={() => void runSearch()}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Search"
            placeholderTextColor="#777"
            style={styles.input}
          />
          <View style={styles.cardRow}>
            <Pressable
              onPress={() => setSearchCase((on) => !on)}
              style={styles.cardBtn}
              accessibilityLabel="Match Case"
              accessibilityState={{selected: searchCase}}
            >
              <Text style={styles.menuLabel}>{searchCase ? 'Aa · on' : 'Aa'}</Text>
            </Pressable>
            <Pressable
              onPress={() => setSearchRegex((on) => !on)}
              style={styles.cardBtn}
              accessibilityLabel="Use Regular Expression"
              accessibilityState={{selected: searchRegex}}
            >
              <Text style={styles.menuLabel}>{searchRegex ? '.* · on' : '.*'}</Text>
            </Pressable>
            <Pressable onPress={() => void runSearch()} style={styles.cardBtn}>
              <Text style={styles.menuLabel}>Search</Text>
            </Pressable>
          </View>
          {searchNote ? <Text style={styles.searchNote}>{searchNote}</Text> : null}
          <ScrollView testID="search-hits" keyboardShouldPersistTaps="handled">
            {searchHits.map((hit) => (
              <Pressable
                key={`${hit.uri}:${hit.line}:${hit.preview}`}
                style={styles.menuRow}
                onPress={() => {
                  const entry = {uri: hit.uri, name: hit.name, type: 'file' as const};
                  void loadFile(entry, hit.line);
                }}
              >
                <Text style={styles.menuLabel}>
                  {hit.name}:{hit.line}
                </Text>
                <Text style={styles.hitPreview} numberOfLines={1}>
                  {hit.preview}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : activeActivity === 'debug' ? (
        <ScrollView testID="activity-debug" style={styles.placeholderBox}>
          <Text style={styles.placeholderText}>
            {debugStopped
              ? `${debugStopped.reason} · line ${debugStopped.line}`
              : 'Use Run in the title bar. Continue/Stop appear while stopped.'}
          </Text>
          {breakLines.map((bp) => (
            <Text key={bp} style={styles.placeholderText}>
              ● {bp}
            </Text>
          ))}
        </ScrollView>
      ) : activeActivity === 'webviews' ? (
        <WebviewViewsPane />
      ) : (
        <ExtensionsView />
      )}
    </View>
  );

  const mainColumn = (
    <View style={styles.mainCol}>
      <View style={styles.mainCol}>
        {titlePart}
        {editorPart}
        {panelHandle}
        {panelPart}
        {statusPart}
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
      {(termFocused || termNativeId) && layout.panelOpen && panelTab === 'terminal' ? (
        <ExtraKeys
          mode="terminal"
          keyboardHeight={keyboard}
          focused
          ctrlActive={ctrlArmed}
          onKey={termNativeId ? onNativeTermKey : onTermKey}
        />
      ) : (
        <ExtraKeys
          mode="editor"
          keyboardHeight={keyboard}
          focused={editorFocused && !!selectedUri && !activeWebview}
          onKey={(key) => monaco.current?.key(key)}
        />
      )}

      <SafeModal visible={menuOpen} onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.menuScrim} onPress={() => setMenuOpen(false)}>
          <View style={styles.menu}>
            {[
              ['Save', () => void executeCommand(SAVE_FILE_COMMAND_ID)],
              ['New file', () => onNewUntitled()],
              [
                'Rename',
                () => {
                  setNameKind('rename');
                  setNameValue(selectedName ?? '');
                },
              ],
              [
                'Copy',
                () => {
                  setNameKind('copy');
                  setNameValue(selectedName ? `copy-${selectedName}` : 'copy.txt');
                },
              ],
              ['Delete', () => deleteSelected()],
              ['Find', () => monaco.current?.find()],
              ['Replace', () => monaco.current?.replace()],
              [
                'Search in Files',
                () => {
                  void executeCommand('workbench.action.findInFiles');
                },
              ],
              ['Go to File', () => void openQuickOpen()],
              ['Settings', () => setSettingsOpen(true)],
              [
                'Go to Line',
                () => {
                  setNameKind('goto');
                  setNameValue(String(line));
                },
              ],
              ['Close folder', () => closeFolder()],
            ].map(([label, action]) => (
              <Pressable
                key={label as string}
                style={styles.menuRow}
                onPress={() => {
                  setMenuOpen(false);
                  (action as () => void)();
                }}
              >
                <Text style={styles.menuLabel}>{label as string}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </SafeModal>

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

      <CardModal visible={quickOpen} onClose={closeQuickOpen} title="Go to File">
        <TextInput
          value={quickQuery}
          onChangeText={setQuickQuery}
          onKeyPress={onEscapeKey(closeQuickOpen)}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Filename"
          placeholderTextColor="#777"
          style={styles.input}
        />
        <ScrollView style={styles.quickList} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
          {filterFiles(quickQuery, quickFiles).map((file) => (
            <Pressable key={file.uri} style={styles.menuRow} onPress={() => onOpenFile(file)}>
              <Text style={styles.menuLabel}>{file.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </CardModal>

      <CardModal visible={nameKind !== null} onClose={() => setNameKind(null)} title={nameKind ? NAME_TITLE[nameKind] : undefined}>
        <TextInput
          value={nameValue}
          onChangeText={setNameValue}
          onKeyPress={onEscapeKey(() => setNameKind(null))}
          autoFocus
          style={styles.input}
          placeholderTextColor="#777"
        />
        <View style={styles.cardRow}>
          <Pressable onPress={() => setNameKind(null)} style={styles.cardBtn}>
            <Text style={styles.menuLabel}>Cancel</Text>
          </Pressable>
          <Pressable onPress={() => void runNamed()} style={[styles.cardBtn, styles.cardOk]}>
            <Text style={styles.primaryLabel}>OK</Text>
          </Pressable>
        </View>
      </CardModal>

      <DeviceCheck
        forceOpen={deviceCheckOpen}
        onClose={() => {
          setDeviceCheckOpen(false);
          setLaunchCardsDone(true);
        }}
      />
      <UpdateDialog autoReady={launchCardsDone} />
      <CardModal visible={settingsOpen} onClose={() => setSettingsOpen(false)} title="Settings">
        {settingsError ? <Text style={styles.err}>{settingsError}</Text> : null}
        <Text style={[styles.menuLabel, styles.settingSection]}>editor.fontSize · {fontSize}px</Text>
        <View style={styles.cardRow}>
          <Pressable
            onPress={() => bumpFont(-1)}
            style={styles.settingBtn}
            accessibilityLabel="Decrease Font Size"
          >
            <Text style={styles.menuLabel}>−</Text>
          </Pressable>
          <Pressable
            onPress={() => bumpFont(1)}
            style={styles.settingBtn}
            accessibilityLabel="Increase Font Size"
          >
            <Text style={styles.menuLabel}>+</Text>
          </Pressable>
        </View>
        <Text style={[styles.menuLabel, styles.settingSection]}>Color Theme</Text>
        {COLOR_THEME_IDS.map(id => (
          <Pressable
            key={id}
            onPress={() => void applyTheme(id)}
            style={styles.settingRow}
            accessibilityLabel={id}
          >
            <Text style={styles.menuLabel}>
              {id}
              {themeId === id ? ' · on' : ''}
            </Text>
          </Pressable>
        ))}
        <Pressable
          style={styles.settingRow}
          accessibilityLabel="Open-source licenses"
          testID="settings-licenses"
          onPress={() => {
            setSettingsOpen(false);
            setLicensesOpen(true);
          }}
        >
          <Text style={styles.menuLabel}>Open-source licenses</Text>
        </Pressable>
        <Pressable
          style={styles.settingRow}
          accessibilityLabel="Check for updates"
          testID="settings-check-updates"
          onPress={() => {
            setSettingsOpen(false);
            void checkForUpdates({manual: true});
          }}
        >
          <Text style={styles.menuLabel}>Check for updates</Text>
        </Pressable>
      </CardModal>
      <CardModal
        visible={licensesOpen}
        onClose={() => setLicensesOpen(false)}
        title="Open-Source Licenses"
        scroll={false}>
        <LicensesView />
      </CardModal>

      <CardModal visible={vsixOpen} onClose={() => setVsixOpen(false)} title="Install from VSIX">
        {vsixError ? <Text style={styles.err}>{vsixError}</Text> : null}
        <TextInput
          value={vsixPath}
          onChangeText={setVsixPath}
          onKeyPress={onEscapeKey(() => setVsixOpen(false))}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="file:// path under workspace"
          placeholderTextColor="#777"
          style={styles.input}
        />
        <View style={styles.cardRow}>
          <Pressable onPress={() => setVsixOpen(false)} style={styles.cardBtn}>
            <Text style={styles.menuLabel}>Cancel</Text>
          </Pressable>
          <Pressable onPress={() => void installVsixFromOverlay()} style={[styles.cardBtn, styles.cardOk]}>
            <Text style={styles.primaryLabel}>Install</Text>
          </Pressable>
        </View>
      </CardModal>

      <CardModal visible={taskOpen} onClose={() => setTaskOpen(false)} title="Run Task">
        {taskChoices.map((task) => (
          <Pressable
            key={task.id}
            style={styles.menuRow}
            onPress={() => void startWorkspaceTask(task.id)}
            accessibilityLabel={task.label}
          >
            <Text style={styles.menuLabel}>{task.label}</Text>
          </Pressable>
        ))}
      </CardModal>

      <CardModal visible={codeActionChoices.length > 0} onClose={() => closeCodeActions()} title="Code Actions">
        {codeActionChoices.map((action) => (
          <Pressable
            key={`${action.handle}:${action.cacheId}:${action.index}`}
            style={styles.menuRow}
            onPress={() => closeCodeActions(action)}
            accessibilityLabel={action.title}
          >
            <Text style={styles.menuLabel}>{action.title}</Text>
          </Pressable>
        ))}
      </CardModal>

      <HoverOverlay text={hover} onClose={() => setHover(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#1e1e1e' },
  landscapeRow: { flex: 1, flexDirection: 'row' },
  mainCol: { flex: 1, minWidth: 0 },
  editorCol: { flex: 1, minWidth: 0 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 4,
    backgroundColor: '#2d2d2d',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#111',
    gap: 4,
  },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontSize: 15, fontWeight: '600', flex: 1 },
  err: { color: '#f66', paddingHorizontal: 12, paddingVertical: 4 },
  toast: {
    position: 'absolute',
    top: 8,
    left: 12,
    right: 12,
    color: '#fff',
    backgroundColor: '#252526',
    borderLeftWidth: 3,
    borderLeftColor: '#007acc',
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    elevation: 6,
  },
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#5a3e00',
  },
  bannerText: { color: '#fff', flexBasis: '100%' },
  bannerBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#007acc' },
  bannerBtnLabel: { color: '#fff', fontWeight: '600' },
  editor: { flex: 1, minWidth: 0 },
  tabBar: {
    maxHeight: 40,
    backgroundColor: '#252526',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#111',
  },
  tabRow: { alignItems: 'center', paddingHorizontal: 4 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingLeft: 10,
    marginRight: 4,
    backgroundColor: '#2d2d2d',
    borderRadius: 4,
  },
  tabActive: {
    backgroundColor: '#1e1e1e',
    borderColor: '#007acc',
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabHit: { maxWidth: 140, minHeight: 36, justifyContent: 'center' },
  tabLabel: { color: '#ccc', fontSize: 13 },
  tabClose: { minWidth: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
  panel: {
    backgroundColor: '#1e1e1e',
    overflow: 'hidden',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#111',
  },
  panelShut: { height: 0 },
  panelHandle: { height: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#252526' },
  panelGrip: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#5a5a5a' },
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    minHeight: STATUS_BAR_HEIGHT,
    alignItems: 'center',
    backgroundColor: '#007acc',
  },
  statusText: { color: '#fff', fontSize: 12 },
  sidebarPane: { backgroundColor: '#252526', paddingTop: 12, overflow: 'hidden' },
  sidebarPortrait: { width: '78%' },
  sidebarLandscape: { width: '36%' },
  sidebarShut: { width: 0 },
  drawerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  drawerTitle: {
    color: '#fff',
    fontWeight: '700',
    paddingHorizontal: 16,
    marginBottom: 8,
    flex: 1,
  },
  placeholderBox: {flex: 1, paddingHorizontal: 16, paddingTop: 8},
  placeholderText: {color: '#888', fontSize: 15},
  menuScrim: {
    flex: 1,
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 48,
    paddingRight: 8,
  },
  menu: { backgroundColor: '#3c3c3c', minWidth: 200, borderRadius: 4, paddingVertical: 4 },
  menuRow: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  menuLabel: { color: '#eee', fontSize: 16 },
  settingRow: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#3c3c3c',
    borderRadius: 4,
    backgroundColor: '#2d2d2d',
  },
  settingBtn: {
    minHeight: 44,
    minWidth: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: '#3c3c3c',
    borderRadius: 4,
    backgroundColor: '#2d2d2d',
  },
  settingSection: { color: '#9d9d9d', fontSize: 13, marginTop: 16 },
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    marginBottom: 8,
  },
  quickList: { maxHeight: 280 },
  searchNote: { color: '#9cdcfe', marginBottom: 8 },
  hitPreview: { color: '#888', fontSize: 13 },
  cardRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
  cardBtn: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  cardOk: {
    backgroundColor: '#007acc',
    borderRadius: 4,
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  primaryLabel: { color: '#fff', fontWeight: '700' },
});
