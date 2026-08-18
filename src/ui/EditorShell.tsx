/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  BackHandler,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { createFileService } from '../services/HeadlessHost';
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
import { syncFromSaf } from '../host/mirror';
import { searchFiles } from '../host/search';
import {
  closeFolder as unpublishFolder,
  getWorkspaceIdentity,
  openFolder as publishFolder,
  resumeFolder,
} from '../host/workspace';
import { isUntitled, openUntitled, saveActive } from '../host/workingCopy';
import { getConfiguration, updateConfiguration } from '../host/configuration';
import {
  contributedLanguage,
  contributedViews,
  installExtension,
  listExtensions,
  setEnablement,
  subscribeExtensions,
  type ExtensionDTO,
  customEditorPatterns,
} from '../host/extensions';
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
import { startExtHost } from '../host/extHost';
import { completeItems, definitionAt, formatText, hoverAt } from '../host/languageFeatures';
import {
  listMarkers,
  markersAvailable,
  subscribeMarkers,
} from '../host/markers';
import {
  getScmState,
  initScm,
  refreshScm,
  subscribeScm,
  type ScmStateDTO,
} from '../host/scm';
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
import { clipboard } from '../host/app';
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
import type { MarkerDTO } from './monaco/protocol';
import { filterCommands, filterFiles, paletteCommands } from './commands';
import { HoverOverlay } from './hover';
import { ExtWebView } from './ExtWebView';
import { EmptyWorkspace } from './EmptyWorkspace';
import { editorTab, formatFileError, listExplorerRoot } from './explorer';
import { FileTree } from './FileTree';
import { languageLabel, languageOf } from './languageOf';
import {
  ACTIVITY_IDS,
  ACTIVITY_LABEL,
  DEFAULT_PANEL_HEIGHT,
  type ActivityId,
  clampPanelHeight,
  openExplorer,
  toLayoutDTO,
} from './layout';
import { MonacoEditor, type MonacoHandle } from './MonacoEditor';
import { PanelHost, toggleTerminalPanel, type PanelTabId } from './panelHost';
import { MAX_SEARCH_HITS, type SearchHit } from './searchHits';
import {
  PROBE_LABEL,
  createTermBind,
  formatPtyEvent,
  onPanelMetrics,
  openTerm,
  ptySize,
  restartTerm,
  startPump,
  submitTerm,
  attachTerm,
  type TermMode,
} from './terminal';

type NameKind = 'new' | 'rename' | 'copy' | 'goto' | null;
type Tab = { uri: string; name: string };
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
const ACTIVITY_GLYPH: Record<ActivityId, string> = {
  explorer: '☰',
  search: '⌕',
  scm: '⎇',
  debug: '▷',
  extensions: '▦',
};

export function EditorShell() {
  const monaco = useRef<MonacoHandle>(null);
  const dispatchRef = useRef<(id: string) => unknown>(() => {});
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
  const reset = useWorkspaceStore((s) => s.reset);
  const [entries, setEntries] = useState<Array<FileEntryDTO>>([]);
  const [childrenByUri, setChildrenByUri] = useState<Record<string, Array<FileEntryDTO>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saveArmed, setSaveArmed] = useState(false);
  const [status, setStatus] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeActivity, setActiveActivity] = useState<ActivityId>('explorer');
  const { width, height } = useWindowDimensions();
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
  const term = useRef(createTermBind());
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
  const [tabs, setTabs] = useState<Array<Tab>>([]);
  const [line, setLine] = useState(1);
  const [col, setCol] = useState(1);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickFiles, setQuickFiles] = useState<Array<FileEntry>>([]);
  const [searchOpen, setSearchOpen] = useState(false);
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
  const [wrapOn, setWrapOn] = useState(false);
  const [fontSize, setFontSize] = useState(editorFontFromConfig);
  const [themeId, setThemeId] = useState(themeFromConfig);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskChoices, setTaskChoices] = useState<TaskDTO[]>([]);
  const [tests, setTests] = useState<TestItemDTO[]>([]);
  const [testError, setTestError] = useState<string | undefined>();
  const [testOutcomes, setTestOutcomes] = useState<{[id: string]: string}>({});
  const [hover, setHover] = useState<string | null>(null);
  const [scm, setScm] = useState<ScmStateDTO>(getScmState());
  const [debugStopped, setDebugStopped] = useState(getStopped());
  const [breakLines, setBreakLines] = useState<number[]>([]);
  const [extensions, setExtensions] = useState<ExtensionDTO[]>([]);
  const [activeWebview, setActiveWebview] = useState<WebviewDTO | null>(null);
  const lineRef = useRef(1);
  const colRef = useRef(1);
  const selectedUriRef = useRef(selectedUri);
  const langRef = useRef(lang);
  lineRef.current = line;
  colRef.current = col;
  selectedUriRef.current = selectedUri;
  langRef.current = lang;
  const selectedName =
    entries.concat(Object.values(childrenByUri).flat()).find((e) => e.uri === selectedUri)?.name ??
    tabs.find((t) => t.uri === selectedUri)?.name;

  const refresh = useCallback(async (_tree?: string) => {
    setEntries(await listExplorerRoot(getWorkspaceIdentity()));
  }, []);

  useEffect(() => {
    void (async () => {
      const identity = await resumeFolder();
      const last = identity?.safTreeUri ?? files().restoreLastTree();
      if (last) {
        if (!identity) {
          await publishFolder(last).catch(() => {});
        }
        setWorkspaceUri(last);
        await syncFromSaf().catch(() => {});
        await startExtHost().catch(() => {});
        await refresh(last).catch((err) => {
          setError(formatFileError(err));
        });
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

  useEffect(() => {
    if (!panelOpen) {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPanelOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [panelOpen]);

  useEffect(() => {
    if (!panelOpen || panelTab !== 'terminal') {
      return;
    }
    void (async () => {
      try {
        const note = await openTerm(term.current, ptySize(width, DEFAULT_PANEL_HEIGHT));
        if (note) {
          setTermLog((prev) => `${prev}${note}`);
        }
        syncTermChrome();
      } catch (err) {
        setTermLog((prev) => `${prev}${err instanceof Error ? err.message : String(err)}\n${PROBE_LABEL}\n`);
        syncTermChrome();
      }
    })();
  }, [panelOpen, panelTab, workspaceUri, width]);

  useEffect(() => {
    if (!panelOpen || panelTab !== 'terminal' || termMode !== 'pty' || !termSessionId) {
      return;
    }
    return startPump(term.current, (event) => {
      setTermLog((prev) => `${prev}${formatPtyEvent(event)}`);
      setTermMode(term.current.mode);
      setTermSessionId(term.current.session?.id ?? null);
    });
  }, [panelOpen, panelTab, termMode, termSessionId]);

  useEffect(() => {
    if (!panelOpen || panelTab !== 'terminal') {
      return;
    }
    void onPanelMetrics(term.current, width, clampPanelHeight(DEFAULT_PANEL_HEIGHT, height));
  }, [panelOpen, panelTab, width, height]);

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
    setExtensions(listExtensions());
    return subscribeExtensions(() => setExtensions(listExtensions()));
  }, []);

  useEffect(() => {
    monaco.current?.font(fontSize);
  }, [fontSize]);

  useEffect(() => {
    monaco.current?.diagnostics(markers);
  }, [markers]);

  const openFolder = async () => {
    try {
      const uri = await files().pickTree();
      await publishFolder(uri);
      await syncFromSaf().catch(() => {});
      await startExtHost().catch(() => {});
      setWorkspaceUri(uri);
      setTabs([]);
      await refresh(uri);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('CANCELLED')) {
        return;
      }
      setError(message);
    }
  };

  const loadFile = async (entry: { uri: string; name: string }, line?: number) => {
    try {
      const loaded = await read(entry.uri);
      const nextLang = contributedLanguage(entry.name) ?? languageOf(entry.name);
      if (matchesCustomEditor(entry.name, customEditorPatterns())) {
        const wv = createWebview(entry.name, customEditorHtml(entry.uri));
        setActiveWebview(wv);
        setLang(nextLang);
        setSelectedUri(entry.uri);
        setDirty(false);
        setSidebarOpen(false);
        setQuickOpen(false);
        setSearchOpen(false);
        setTabs((prev) =>
          prev.some((t) => t.uri === entry.uri) ? prev : [...prev, editorTab(entry)],
        );
        setError(null);
        return;
      }
      setActiveWebview(null);
      monaco.current?.load(loaded.text, nextLang);
      if (line && line > 0) {
        monaco.current?.goto(line);
      }
      setLang(nextLang);
      setSelectedUri(entry.uri);
      const lines = getBreakpoints(entry.uri);
      setBreakLines(lines);
      monaco.current?.breakpoints(lines);
      setDirty(false);
      setSidebarOpen(false);
      setQuickOpen(false);
      setSearchOpen(false);
      setTabs((prev) =>
        prev.some((t) => t.uri === entry.uri) ? prev : [...prev, editorTab(entry)],
      );
      setError(null);
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  const onOpenFile = (entry: FileEntryDTO) => {
    if (dirty) {
      Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => void loadFile(entry) },
      ]);
      return;
    }
    void loadFile(entry);
  };

  const closeTab = (uri: string) => {
    if (activeWebview) {
      disposeWebview(activeWebview.id);
      setActiveWebview(null);
    }
    const next = tabs.filter((t) => t.uri !== uri);
    setTabs(next);
    if (selectedUri !== uri) {
      return;
    }
    const fallback = next[next.length - 1];
    if (fallback) {
      void loadFile(fallback);
      return;
    }
    setSelectedUri(null);
    monaco.current?.load('', 'plaintext');
    setLang('plaintext');
    setDirty(false);
  };

  const onOpenDir = async (entry: FileEntryDTO) => {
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

  const onSave = () => {
    if (selectedUri && isUntitled(selectedUri)) {
      setNameKind('new');
      setNameValue('untitled.txt');
      return;
    }
    if (!dirty) {
      return;
    }
    setSaveArmed(true);
    monaco.current?.requestSave();
  };

  const onText = async (text: string) => {
    setSaveArmed(false);
    if (!selectedUri) {
      return;
    }
    try {
      const result = await saveActive({ uri: selectedUri, text });
      if ('untitled' in result && result.untitled) {
        setNameKind('new');
        setNameValue('untitled.txt');
        return;
      }
      setStatus('Saved');
      if (workspaceUri) {
        await refresh(workspaceUri);
      }
      void refreshScm();
    } catch (err) {
      setError(formatFileError(err));
    }
  };

  const confirmIfDirty = (action: () => void) => {
    if (!dirty) {
      action();
      return;
    }
    Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: action },
    ]);
  };

  const onNewUntitled = () => {
    confirmIfDirty(() => {
      const buf = openUntitled();
      monaco.current?.load('', languageOf(buf.name));
      setSelectedUri(buf.uri);
      setLang(languageOf(buf.name));
      setTabs((prev) =>
        prev.some((t) => t.uri === buf.uri) ? prev : [...prev, { uri: buf.uri, name: buf.name }],
      );
      setDirty(false);
    });
  };

  const closeFolder = () => {
    confirmIfDirty(() => {
      if (workspaceUri) {
        files().releaseTree(workspaceUri);
      }
      void unpublishFolder();
      reset();
      setEntries([]);
      setChildrenByUri({});
      setTabs([]);
      setLang('plaintext');
    });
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
    if (!workspaceUri || !name) {
      return;
    }
    try {
      if (kind === 'new') {
        const created = await files().create(workspaceUri, workspaceUri, name);
        if (selectedUri && isUntitled(selectedUri)) {
          const old = selectedUri;
          setSelectedUri(created.uri);
          setLang(languageOf(name));
          setTabs((prev) => prev.map((t) => (t.uri === old ? { uri: created.uri, name } : t)));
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
        setTabs((prev) => prev.map((t) => (t.uri === selectedUri ? { uri: next, name } : t)));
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
              setTabs((prev) => prev.filter((t) => t.uri !== selectedUri));
              setSelectedUri(null);
              monaco.current?.load('', 'plaintext');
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
        size: ptySize(width, DEFAULT_PANEL_HEIGHT),
        probe: (probeCmd) => files().runCommand(probeCmd),
      });
      if (extra) {
        setTermLog((prev) => `${prev}${extra}`);
      }
      syncTermChrome();
      setError(null);
    } catch (err) {
      setTermLog(
        (prev) => `${prev}${err instanceof Error ? err.message : String(err)}\n`,
      );
      syncTermChrome();
    }
  };

  const onRestartTerm = async () => {
    try {
      const note = await restartTerm(term.current, ptySize(width, DEFAULT_PANEL_HEIGHT));
      setTermLog(note);
      syncTermChrome();
    } catch (err) {
      setTermLog(err instanceof Error ? err.message : String(err));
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
  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery('');
    setSearchHits([]);
    setSearchNote('');
  };

  const showHover = async (): Promise<string> => {
    const text = await hoverAt({line: lineRef.current, column: colRef.current});
    if (text) {
      setHover(text);
    } else {
      setStatus('No hover');
    }
    return text;
  };

  const revealDefinition = async (): Promise<void> => {
    const loc = await definitionAt({line: lineRef.current, column: colRef.current});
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

  const formatDocument = async (): Promise<string | undefined> => {
    const text = await formatText();
    if (text == null) {
      setStatus('Format unavailable');
      return undefined;
    }
    monaco.current?.load(text, langRef.current);
    return text;
  };

  const startDebug = async () => {
    const identity = getWorkspaceIdentity();
    if (!identity) {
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
      setStatus('Launch failed');
      return undefined;
    }
    if (result.uri && result.uri !== selectedUriRef.current) {
      const name = result.uri.split('/').pop() ?? result.uri;
      await loadFile({uri: result.uri, name}, result.line);
    } else {
      monaco.current?.goto(result.line);
    }
    setActiveActivity('debug');
    setSidebarOpen(true);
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
      setSearchQuery('');
      setSearchHits([]);
      setSearchNote('');
      setSearchOpen(true);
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
    } else if (id === 'editor.action.formatDocument') {
      return formatDocument();
    } else if (id === 'workbench.action.closeFolder') {
      closeFolder();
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
    } else if (id === 'workbench.action.debug.start') {
      return startDebug();
    } else if (id === 'workbench.action.debug.continue') {
      continueDebug();
    } else if (id === 'workbench.action.debug.stop') {
      stopDebug();
    } else if (id === 'workbench.extensions.action.refresh') {
      setExtensions(listExtensions());
    } else if (id === 'workbench.extensions.action.installVSIX') {
      setVsixError('');
      setVsixPath('');
      setVsixOpen(true);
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
    } else if (id === 'workbench.action.openSettings' || id === 'workbench.action.selectTheme') {
      setSettingsError('');
      setSettingsOpen(true);
    }
  };
  dispatchRef.current = dispatchCommand;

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
    return () => {
      setSaveBridge(null);
    };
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
      await installExtension(path);
      setExtensions(listExtensions());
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
  });
  const landscape = layout.orientation === 'landscape';
  const panelSize = layout.panelOpen ? { height: layout.panelHeight } : styles.panelShut;

  const titlePart = (
    <View testID="part-title" style={styles.toolbar}>
      <Pressable
        onPress={() => {
          const next = openExplorer(layout);
          setActiveActivity(next.activeActivity);
          setSidebarOpen(next.sidebarOpen);
        }}
        style={styles.iconBtn}
        accessibilityLabel="Files"
      >
        <Text style={styles.icon}>☰</Text>
      </Pressable>
      <Text style={styles.title} numberOfLines={1}>
        {selectedName ?? 'BRcode'}
      </Text>
      <Pressable
        onPress={() => {
          setPaletteQuery('');
          setPaletteOpen(true);
        }}
        style={styles.iconBtn}
        accessibilityLabel="Command palette"
      >
        <Text style={styles.icon}>⌘</Text>
      </Pressable>
      <Pressable
        onPress={() => {
          const next = toggleTerminalPanel(panelOpen, panelTab);
          setPanelOpen(next.open);
          setPanelTab(next.tab);
        }}
        style={styles.iconBtn}
        accessibilityLabel="Terminal"
      >
        <Text style={styles.icon}>{'>_'}</Text>
      </Pressable>
      <Pressable onPress={() => setMenuOpen(true)} style={styles.iconBtn} accessibilityLabel="Menu">
        <Text style={styles.icon}>⋮</Text>
      </Pressable>
    </View>
  );

  const editorPart = (
    <View testID="part-editor" style={styles.editorCol}>
      {tabs.length ? (
        <ScrollView horizontal style={styles.tabBar} contentContainerStyle={styles.tabRow}>
          {tabs.map((tab) => (
            <View key={tab.uri} style={[styles.tab, tab.uri === selectedUri && styles.tabActive]}>
              <Pressable onPress={() => onOpenFile({ ...tab, type: 'file' })} style={styles.tabHit}>
                <Text style={styles.tabLabel} numberOfLines={1}>
                  {tab.name}
                  {dirty && tab.uri === selectedUri ? ' •' : ''}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (tab.uri === selectedUri) {
                    confirmIfDirty(() => closeTab(tab.uri));
                    return;
                  }
                  closeTab(tab.uri);
                }}
                accessibilityLabel={`Close ${tab.name}`}
                style={styles.tabClose}
              >
                <Text style={styles.tabCloseLabel}>×</Text>
              </Pressable>
            </View>
          ))}
        </ScrollView>
      ) : null}
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {status ? <Text style={styles.status}>{status}</Text> : null}
      <View style={styles.editor}>
        {activeWebview ? (
          <ExtWebView dto={activeWebview} />
        ) : (
          <MonacoEditor
            ref={monaco}
            saveArmed={saveArmed}
            onDirty={setDirty}
            onText={(text) => void onText(text)}
            onCursor={(nextLine, nextCol) => {
              setLine(nextLine);
              setCol(nextCol);
            }}
            onComplete={(requestId, position) => {
              void completeItems(position).then((items) => {
                monaco.current?.completions(items, requestId);
              });
            }}
            onToggleBreakpoint={onToggleBreakpoint}
          />
        )}
      </View>
    </View>
  );

  const panelPart = (
    <View
      testID="part-panel"
      style={[styles.panel, panelSize]}
      pointerEvents={layout.panelOpen ? 'auto' : 'none'}
    >
      <PanelHost
        activeTab={panelTab}
        onSelectTab={setPanelTab}
        onClose={() => setPanelOpen(false)}
        termCmd={termCmd}
        termLog={termLog}
        onTermCmd={setTermCmd}
        onRun={() => void runTerm()}
        termPlaceholder={termMode === 'probe' ? PROBE_LABEL : ''}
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
            : breakLines.length
              ? `${breakLines.length} breakpoint(s)`
              : ''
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
    <View testID="part-status" style={styles.statusBar}>
      <Text style={styles.statusText}>
        Ln {line}, Col {col}
      </Text>
      <Text style={styles.statusText}>{dirty ? 'Modified' : 'Saved'}</Text>
      <Text style={styles.statusText}>{wrapOn ? 'Wrap' : 'No wrap'}</Text>
      <Text style={styles.statusText}>{fontSize}px</Text>
      <Text style={styles.statusText}>{languageLabel(lang)}</Text>
      {scm.branch ? <Text style={styles.statusText}>{scm.branch}</Text> : null}
    </View>
  );

  const activityPart = (
    <View testID="part-activity" style={landscape ? styles.activityRail : styles.activityBar}>
      {ACTIVITY_IDS.map((id) => (
        <Pressable
          key={id}
          onPress={() => {
            if (id === activeActivity && sidebarOpen) {
              setSidebarOpen(false);
              return;
            }
            setActiveActivity(id);
            setSidebarOpen(true);
          }}
          style={[styles.iconBtn, activeActivity === id && sidebarOpen && styles.activityOn]}
          accessibilityLabel={ACTIVITY_LABEL[id]}
          accessibilityState={{ selected: activeActivity === id && sidebarOpen }}
        >
          <Text style={styles.icon}>{ACTIVITY_GLYPH[id]}</Text>
        </Pressable>
      ))}
      <Pressable
        onPress={() => setPanelOpen((open) => !open)}
        style={[styles.iconBtn, panelOpen && styles.activityOn]}
        accessibilityLabel="Panel"
        accessibilityState={{ selected: panelOpen }}
      >
        <Text style={styles.icon}>{panelOpen ? '▾' : '▴'}</Text>
      </Pressable>
    </View>
  );

  const sidebarInner = (
    <View
      testID="part-sidebar"
      pointerEvents={landscape && !layout.sidebarOpen ? 'none' : 'auto'}
      style={[
        styles.sidebarPane,
        landscape
          ? layout.sidebarOpen
            ? styles.sidebarLandscape
            : styles.sidebarShut
          : styles.sidebarPortrait,
      ]}
    >
      <View style={styles.drawerHead}>
        <Text style={styles.drawerTitle} numberOfLines={1}>
          {ACTIVITY_LABEL[activeActivity]}
        </Text>
        <Pressable
          onPress={() => setSidebarOpen(false)}
          style={styles.iconBtn}
          accessibilityLabel="Close sidebar"
        >
          <Text style={styles.icon}>✕</Text>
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
        <ScrollView testID="activity-scm" style={styles.placeholderBox}>
          <Text style={styles.placeholderText}>
            {scm.error ?? (scm.branch ? scm.branch : 'no repository')}
          </Text>
          <Pressable onPress={() => void refreshScm()} style={styles.menuRow} accessibilityLabel="Git: Refresh">
            <Text style={styles.menuLabel}>Refresh</Text>
          </Pressable>
          <Pressable onPress={() => void initScm()} style={styles.menuRow} accessibilityLabel="Git: Initialize Repository">
            <Text style={styles.menuLabel}>Initialize Repository</Text>
          </Pressable>
          {scm.changes.map((change) => (
            <Pressable
              key={change.uri}
              testID={`scm-change-${change.uri}`}
              onPress={() =>
                void onOpenFile({
                  uri: change.uri,
                  name: change.uri.split('/').pop() ?? change.uri,
                  type: 'file',
                })
              }
              style={styles.menuRow}
              accessibilityLabel={`${change.status} ${change.uri}`}
            >
              <Text style={styles.menuLabel}>
                {change.status} {change.uri.split('/').pop()}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : activeActivity === 'debug' ? (
        <ScrollView testID="activity-debug" style={styles.placeholderBox}>
          <Text style={styles.placeholderText}>
            {debugStopped
              ? `${debugStopped.reason} · line ${debugStopped.line}`
              : 'Not stopped'}
          </Text>
          <Pressable
            onPress={() => void startDebug()}
            style={styles.menuRow}
            accessibilityLabel="Start Debugging"
          >
            <Text style={styles.menuLabel}>Start</Text>
          </Pressable>
          <Pressable onPress={() => continueDebug()} style={styles.menuRow} accessibilityLabel="Continue">
            <Text style={styles.menuLabel}>Continue</Text>
          </Pressable>
          <Pressable onPress={() => stopDebug()} style={styles.menuRow} accessibilityLabel="Stop">
            <Text style={styles.menuLabel}>Stop</Text>
          </Pressable>
          {breakLines.map((bp) => (
            <Text key={bp} style={styles.placeholderText}>
              ● {bp}
            </Text>
          ))}
        </ScrollView>
      ) : activeActivity === 'extensions' ? (
        <ScrollView testID="activity-extensions" style={styles.placeholderBox}>
          <Pressable
            testID="install-vsix"
            style={styles.menuRow}
            onPress={() => {
              setVsixError('');
              setVsixPath('');
              setVsixOpen(true);
            }}
            accessibilityLabel="Install from VSIX"
          >
            <Text style={styles.menuLabel}>Install from VSIX</Text>
          </Pressable>
          {extensions.length === 0 ? (
            <Text style={styles.placeholderText}>No extensions</Text>
          ) : (
            extensions.map((ext) => (
              <Pressable
                key={ext.id}
                testID={`extension-${ext.id}`}
                onPress={() =>
                  void setEnablement(
                    ext.id,
                    ext.enablement === 'enabled' ? 'disabled' : 'enabled',
                  )
                }
                style={styles.menuRow}
                accessibilityLabel={`${ext.name} ${ext.version}`}
              >
                <Text style={styles.menuLabel}>
                  {ext.name} {ext.version} · {ext.enablement}
                </Text>
              </Pressable>
            ))
          )}
          {contributedViews().map((view) => (
            <Text key={view.id} style={styles.placeholderText}>
              {view.name}
            </Text>
          ))}
        </ScrollView>
      ) : (
        <View testID={`activity-placeholder-${activeActivity}`} style={styles.placeholderBox}>
          <Text style={styles.placeholderText}>{ACTIVITY_LABEL[activeActivity]}</Text>
        </View>
      )}
    </View>
  );

  const mainColumn = (
    <View style={styles.mainCol}>
      {titlePart}
      {editorPart}
      {panelPart}
      {statusPart}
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

      {landscape ? null : (
        <Modal
          visible={layout.sidebarOpen}
          animationType="fade"
          transparent
          onRequestClose={() => setSidebarOpen(false)}
        >
          <View style={styles.overlayRow}>
            {sidebarInner}
            <Pressable style={styles.scrim} onPress={() => setSidebarOpen(false)} />
          </View>
        </Modal>
      )}

      <Modal
        visible={menuOpen}
        animationType="fade"
        transparent
        onRequestClose={() => setMenuOpen(false)}
      >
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
                  setSearchQuery('');
                  setSearchHits([]);
                  setSearchNote('');
                  setSearchOpen(true);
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
      </Modal>

      <Modal visible={paletteOpen} animationType="fade" transparent onRequestClose={closePalette}>
        <Pressable style={styles.centerScrim} onPress={closePalette}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Command Palette</Text>
            <TextInput
              value={paletteQuery}
              onChangeText={setPaletteQuery}
              onKeyPress={onEscapeKey(closePalette)}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Type a command"
              placeholderTextColor="#777"
              style={styles.input}
            />
            {filterCommands(paletteQuery, paletteCommands()).map((cmd) => (
              <Pressable key={cmd.id} style={styles.menuRow} onPress={() => runCommand(cmd.id)}>
                <Text style={styles.menuLabel}>{cmd.title}</Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={quickOpen} animationType="fade" transparent onRequestClose={closeQuickOpen}>
        <Pressable style={styles.centerScrim} onPress={closeQuickOpen}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Go to File</Text>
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
            <ScrollView style={styles.quickList} keyboardShouldPersistTaps="handled">
              {filterFiles(quickQuery, quickFiles).map((file) => (
                <Pressable key={file.uri} style={styles.menuRow} onPress={() => onOpenFile(file)}>
                  <Text style={styles.menuLabel}>{file.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={searchOpen} animationType="fade" transparent onRequestClose={closeSearch}>
        <Pressable style={styles.centerScrim} onPress={closeSearch}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Search in Files</Text>
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              onKeyPress={onEscapeKey(closeSearch)}
              onSubmitEditing={() => void runSearch()}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Query"
              placeholderTextColor="#777"
              style={styles.input}
            />
            <View style={styles.cardRow}>
              <Pressable
                onPress={() => setSearchCase(on => !on)}
                style={styles.cardBtn}
                accessibilityLabel="Match Case"
                accessibilityState={{selected: searchCase}}
              >
                <Text style={styles.menuLabel}>{searchCase ? 'Aa · on' : 'Aa'}</Text>
              </Pressable>
              <Pressable
                onPress={() => setSearchRegex(on => !on)}
                style={styles.cardBtn}
                accessibilityLabel="Use Regular Expression"
                accessibilityState={{selected: searchRegex}}
              >
                <Text style={styles.menuLabel}>{searchRegex ? '.* · on' : '.*'}</Text>
              </Pressable>
            </View>
            <Pressable onPress={() => void runSearch()} style={[styles.cardOk, styles.searchRun]}>
              <Text style={styles.primaryLabel}>Search</Text>
            </Pressable>
            {searchNote ? <Text style={styles.searchNote}>{searchNote}</Text> : null}
            <ScrollView style={styles.quickList} keyboardShouldPersistTaps="handled">
              {searchHits.map((hit) => (
                <Pressable
                  key={`${hit.uri}:${hit.line}:${hit.preview}`}
                  style={styles.menuRow}
                  onPress={() => {
                    const entry = { uri: hit.uri, name: hit.name, type: 'file' as const };
                    if (dirty) {
                      Alert.alert('Discard changes?', 'Unsaved edits will be lost.', [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Discard',
                          style: 'destructive',
                          onPress: () => void loadFile(entry, hit.line),
                        },
                      ]);
                      return;
                    }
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
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={nameKind !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setNameKind(null)}
      >
        <Pressable style={styles.centerScrim} onPress={() => setNameKind(null)}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>
              {nameKind === 'new'
                ? 'New file'
                : nameKind === 'rename'
                ? 'Rename'
                : nameKind === 'goto'
                ? 'Go to Line'
                : 'Copy as'}
            </Text>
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
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={settingsOpen} animationType="fade" transparent onRequestClose={() => setSettingsOpen(false)}>
        <Pressable style={styles.centerScrim} onPress={() => setSettingsOpen(false)}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Settings</Text>
            {settingsError ? <Text style={styles.err}>{settingsError}</Text> : null}
            <Text style={styles.menuLabel}>editor.fontSize · {fontSize}px</Text>
            <View style={styles.cardRow}>
              <Pressable
                onPress={() => bumpFont(-1)}
                style={styles.cardBtn}
                accessibilityLabel="Decrease Font Size"
              >
                <Text style={styles.menuLabel}>−</Text>
              </Pressable>
              <Pressable
                onPress={() => bumpFont(1)}
                style={styles.cardBtn}
                accessibilityLabel="Increase Font Size"
              >
                <Text style={styles.menuLabel}>+</Text>
              </Pressable>
            </View>
            <Text style={styles.menuLabel}>Color Theme</Text>
            {COLOR_THEME_IDS.map(id => (
              <Pressable
                key={id}
                onPress={() => void applyTheme(id)}
                style={styles.menuRow}
                accessibilityLabel={id}
              >
                <Text style={styles.menuLabel}>
                  {id}
                  {themeId === id ? ' · on' : ''}
                </Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={vsixOpen} animationType="fade" transparent onRequestClose={() => setVsixOpen(false)}>
        <Pressable style={styles.centerScrim} onPress={() => setVsixOpen(false)}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Install from VSIX</Text>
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
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={taskOpen} animationType="fade" transparent onRequestClose={() => setTaskOpen(false)}>
        <Pressable style={styles.centerScrim} onPress={() => setTaskOpen(false)}>
          <Pressable style={styles.card} onPress={() => undefined}>
            <Text style={styles.cardTitle}>Run Task</Text>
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
          </Pressable>
        </Pressable>
      </Modal>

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
  icon: { color: '#ccc', fontSize: 18 },
  title: { color: '#fff', fontSize: 15, fontWeight: '600', flex: 1 },
  err: { color: '#f66', paddingHorizontal: 12, paddingVertical: 4 },
  status: { color: '#9f9', paddingHorizontal: 12 },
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
  tabCloseLabel: { color: '#888', fontSize: 18 },
  panel: {
    backgroundColor: '#1e1e1e',
    overflow: 'hidden',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#111',
  },
  panelShut: { height: 0 },
  statusBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    minHeight: 24,
    alignItems: 'center',
    backgroundColor: '#007acc',
  },
  statusText: { color: '#fff', fontSize: 12 },
  activityBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    minHeight: 44,
    backgroundColor: '#333',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#111',
  },
  activityRail: {
    width: 44,
    backgroundColor: '#333',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: '#111',
    alignItems: 'center',
    paddingTop: 4,
  },
  activityOn: { backgroundColor: '#007acc' },
  overlayRow: { flex: 1, flexDirection: 'row' },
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
  scrim: { flex: 1, backgroundColor: '#0008' },
  menuScrim: {
    flex: 1,
    backgroundColor: '#0008',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 48,
    paddingRight: 8,
  },
  menu: { backgroundColor: '#3c3c3c', minWidth: 200, borderRadius: 4, paddingVertical: 4 },
  menuRow: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  menuLabel: { color: '#eee', fontSize: 16 },
  centerScrim: { flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, maxHeight: '80%' },
  cardTitle: { color: '#fff', fontWeight: '600', marginBottom: 12 },
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    marginBottom: 8,
  },
  quickList: { maxHeight: 280 },
  searchRun: { alignSelf: 'flex-start', marginBottom: 8 },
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

function onEscapeKey(close: () => void) {
  return (event: { nativeEvent: { key: string } }) => {
    if (event.nativeEvent.key === 'Escape') {
      close();
    }
  };
}
