/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useRef, useState, type ComponentProps, type MutableRefObject, type RefObject } from 'react';
import {selectedText} from '../../host/editors';
import {requestSearch} from '../searchRequests';
import { clipboard } from '../../host/app';
import {
  EDITOR_MENU_COMMANDS,
  SAVE_FILE_COMMAND_ID,
  bindCommand,
  listCommands,
  setSaveBridge,
} from '../../host/commands';
import { continueDebug, launch as launchDebug, stopDebug, toggleBreakpoint } from '../../host/debug';
import {
  EXT_HOST_STATUS_COMMAND_ID,
  RESTART_EXT_HOST_COMMAND_ID,
  RESTRICT_WORKSPACE_COMMAND_ID,
  TRUST_WORKSPACE_COMMAND_ID,
  describeExtHostStatus,
  getExtHostStatus,
  restartExtHost,
  setWorkspaceTrust,
} from '../../host/extHost';
import { getConfiguration, updateConfiguration, type Json } from '../../host/configuration';
import { selectTheme } from './selectTheme';
import { installExtension } from '../../host/extensions';
import { RESET_BUILDS_COMMAND_ID, resetBuildOverrides } from '../../host/glibcBuilds';
import { definitionAt, hoverAt, workspaceSymbols, type WorkspaceSymbolHit } from '../../host/languageFeatures';
import { setMarketplaceConsent } from '../../host/marketplace';
import { COPY_GUIDE_COMMAND_ID, copyGuideForChat, DOCUMENTATION_COMMAND_ID } from '../../host/agentGuide';
import { syncWorkspace } from '../../host/mirror';
import { clearOutput, getOutput } from '../../host/output';
import { initScm, refreshScm } from '../../host/scm';
import { lastTaskError, listTasks, runTask, type TaskDTO } from '../../host/tasks';
import { getWorkspaceIdentity, toFileUri } from '../../host/workspace';
import { OPEN_FILE_COMMAND_ID, SHOW_EXTENSION_VIEWS_COMMAND_ID, SHOW_PALETTE_COMMAND_ID } from '../../host/workbench';
import { confirmCode } from '../ExtensionsView';
import { contributeToggleCommand, useKeyboardVisibility } from '../keyboard/controller';
import { zoomPicture } from '../ImagePreview';
import { CUSTOMIZE_KEYS_COMMAND_ID, contributeCustomizeCommand } from '../keyboard/customize';
import { finishCodeActions, presentCodeActions } from '../codeActions';
import type { CodeActionDTO } from '../monaco/protocol';
import { toggleTerminalPanel, type ActivityId, type PanelTabId } from '../layout';
import type { MonacoHandle } from '../MonacoEditor';
import { autoSaveMode } from './useAutoSave';
import { DEBUG_UNAVAILABLE, type useWorkbenchFeeds } from './useWorkbenchFeeds';
import type { NameKind, SymbolDialog, TaskDialog, VsixDialog } from './Dialogs';
import type { useTerminal } from './useTerminal';
import { MAX_ZOOM_LEVEL, MIN_ZOOM_LEVEL } from './useChrome';

// Palette commands that run the Monaco action of the same id, so extension providers answer them.
const EDITOR_ACTIONS = [
  'editor.action.formatDocument',
  'editor.action.rename',
  'editor.action.goToReferences',
  'editor.action.quickOutline',
  ...EDITOR_MENU_COMMANDS.map((cmd) => cmd.id),
];

const VIEW_ACTIVITIES: Record<string, ActivityId> = {
  'workbench.view.explorer': 'explorer',
  'workbench.view.search': 'search',
  'workbench.view.scm': 'scm',
  'workbench.view.debug': 'debug',
  'workbench.view.extensions': 'extensions',
};

const setUserSetting = (key: string, value: Json) => void updateConfiguration(key, value, 'user').catch(() => {});

const zoomTo = (delta: number | null) => {
  const level = getConfiguration('window.zoomLevel');
  const current = typeof level === 'number' ? level : 0;
  setUserSetting('window.zoomLevel', delta === null ? 0 : Math.min(MAX_ZOOM_LEVEL, Math.max(MIN_ZOOM_LEVEL, current + delta)));
};

type Context = {
  monaco: RefObject<MonacoHandle | null>;
  lineRef: MutableRefObject<number>;
  colRef: MutableRefObject<number>;
  selectedUriRef: MutableRefObject<string | null>;
  line: number;
  wrapOn: boolean;
  setWrapOn: (on: boolean) => void;
  panelOpen: boolean;
  sidebarOpen: boolean;
  panelTab: PanelTabId;
  setPanelOpen: (open: boolean) => void;
  setPanelTab: (tab: PanelTabId) => void;
  terminal: Pick<ReturnType<typeof useTerminal>, 'attach' | 'resize'>;
  feeds: Pick<
    ReturnType<typeof useWorkbenchFeeds>,
    'pullOutput' | 'refreshTests' | 'runOneTest' | 'setDebugNote' | 'setBreakLines'
  >;
  setStatus: (message: string) => void;
  setError: (message: string) => void;
  setActiveActivity: (id: ActivityId) => void;
  setSidebarOpen: (open: boolean) => void;
  setNameKind: (kind: NameKind) => void;
  setNameValue: (value: string) => void;
  setPaletteOpen: (open: boolean) => void;
  setPaletteQuery: (query: string) => void;
  setDeviceCheckOpen: (open: boolean) => void;
  onSave: () => boolean;
  onNewUntitled: () => void;
  openQuickOpen: () => Promise<void>;
  closeFolder: () => void;
  closeTab: (uri: string) => void;
  loadFile: (entry: { uri: string; name: string }, line?: number) => Promise<void>;
  onRunActive: () => Promise<void>;
  bumpFont: (delta: number) => void;
  openSettings: (query?: string) => void;
  openLicenses: () => void;
  openGuide: () => Promise<void>;
  /** Undefined turns the shown Markdown file's preview over. */
  previewShown: (on?: boolean) => void;
  pageInBrowser: () => void;
  openStatusItems: () => void;
  openCustomizeKeys: () => void;
  fileAction: (kind: 'rename' | 'copy' | 'delete') => void;
};

/** Command dispatch for the palette, keybindings and extensions, plus the dialogs only commands open. */
export function useWorkbenchCommands(ctx: Context) {
  const {
    monaco,
    lineRef,
    colRef,
    selectedUriRef,
    feeds,
    terminal,
    setStatus,
    setError,
    setPanelOpen,
    setPanelTab,
    setActiveActivity,
    setSidebarOpen,
    setPaletteOpen,
    setPaletteQuery,
    loadFile,
  } = ctx;
  const [hover, setHover] = useState<string | null>(null);
  const [taskOpen, setTaskOpen] = useState(false);
  const [taskChoices, setTaskChoices] = useState<TaskDTO[]>([]);
  const [codeActionChoices, setCodeActionChoices] = useState<CodeActionDTO[]>([]);
  const [vsixOpen, setVsixOpen] = useState(false);
  const [vsixPath, setVsixPath] = useState('');
  const [vsixError, setVsixError] = useState('');
  const [symbolOpen, setSymbolOpen] = useState(false);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [symbolHits, setSymbolHits] = useState<WorkspaceSymbolHit[]>([]);
  const symbolQueryRef = useRef('');
  const dispatchRef = useRef<(id: string, args?: unknown[]) => unknown>(() => {});
  const loadFileRef = useRef<Context['loadFile']>(async () => {});

  const startWorkspaceTask = async (id: string) => {
    setTaskOpen(false);
    const session = await runTask(id);
    if (!session) {
      setError(lastTaskError() || 'No tasks');
      return;
    }
    terminal.attach(session.id);
    setPanelOpen(true);
    setPanelTab('terminal');
    terminal.resize();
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

  const searchSymbols = async (query: string) => {
    symbolQueryRef.current = query;
    setSymbolQuery(query);
    const hits = await workspaceSymbols(query);
    if (symbolQueryRef.current === query) {
      setSymbolHits(hits);
    }
  };

  const openSymbols = () => {
    setSymbolOpen(true);
    return searchSymbols('');
  };

  const pickSymbol = async (hit: WorkspaceSymbolHit) => {
    setSymbolOpen(false);
    const current = selectedUriRef.current;
    // The sidecar names the open file by its file:// mirror; reloading it would replace the unsaved buffer.
    if (current && toFileUri(current) === hit.uri) {
      monaco.current?.goto(hit.line);
      return;
    }
    await loadFile({uri: hit.uri, name: decodeURIComponent(hit.uri.split('/').pop() ?? '')}, hit.line);
  };

  const startDebug = async () => {
    const identity = getWorkspaceIdentity();
    setPanelOpen(true);
    setPanelTab('debug');
    if (!identity) {
      feeds.setDebugNote('Debug unavailable · no workspace');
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
      feeds.setDebugNote('Debug unavailable · launch failed');
      setStatus('Launch failed');
      return undefined;
    }
    feeds.setDebugNote(DEBUG_UNAVAILABLE);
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
    feeds.setBreakLines(lines);
    monaco.current?.breakpoints(lines);
  };

  const dispatchCommand = (id: string, args: unknown[] = []) => {
    if (id === SAVE_FILE_COMMAND_ID) {
      ctx.onSave();
    } else if (id === 'workbench.action.files.newFile') {
      ctx.onNewUntitled();
    } else if (id === 'actions.find') {
      monaco.current?.find();
    } else if (id === 'editor.action.startFindReplaceAction') {
      monaco.current?.replace();
    } else if (id === 'workbench.action.gotoLine') {
      ctx.setNameKind('goto');
      ctx.setNameValue(String(ctx.line));
    } else if (id === 'workbench.action.findInFiles' || id === 'workbench.action.replaceInFiles') {
      setActiveActivity('search');
      setSidebarOpen(true);
      if (id === 'workbench.action.replaceInFiles') {
        requestSearch({showReplace: true});
      }
      void selectedText()
        .then(query => query && requestSearch({query}))
        .catch(() => {});
    } else if (id === 'workbench.action.quickOpen') {
      void ctx.openQuickOpen();
    } else if (id === 'editor.action.toggleWordWrap') {
      const next = !ctx.wrapOn;
      ctx.setWrapOn(next);
      monaco.current?.wrap(next);
    } else if (id === 'editor.action.fontZoomIn') {
      ctx.bumpFont(1);
    } else if (id === 'editor.action.fontZoomOut') {
      ctx.bumpFont(-1);
    } else if (id === 'workbench.action.terminal.toggleTerminal') {
      const next = toggleTerminalPanel(ctx.panelOpen, ctx.panelTab);
      setPanelOpen(next.open);
      setPanelTab(next.tab);
    } else if (id === 'editor.action.showHover') {
      return showHover();
    } else if (id === 'editor.action.revealDefinition') {
      return revealDefinition();
    } else if (id === 'workbench.action.showAllSymbols') {
      return openSymbols();
    } else if (id === 'editor.action.quickFix') {
      return showCodeActions('quickfix');
    } else if (id === 'editor.action.refactor') {
      return showCodeActions('refactor');
    } else if (EDITOR_ACTIONS.includes(id)) {
      monaco.current?.action(id);
    } else if (id === 'workbench.action.closeFolder') {
      ctx.closeFolder();
    } else if (id === 'workbench.action.closeActiveEditor') {
      if (selectedUriRef.current) {
        ctx.closeTab(selectedUriRef.current);
      }
    } else if (id === 'workbench.actions.view.problems') {
      setPanelOpen(true);
      setPanelTab('problems');
    } else if (id === 'workbench.action.output.show') {
      setPanelOpen(true);
      setPanelTab('output');
      feeds.pullOutput();
      return Promise.resolve(getOutput().text);
    } else if (id === 'workbench.action.output.clear') {
      clearOutput();
      feeds.pullOutput();
      return Promise.resolve('');
    } else if (id === 'git.refresh') {
      return refreshScm();
    } else if (id === 'git.init') {
      return initScm();
    } else if (id === 'workbench.action.debug.run') {
      return ctx.onRunActive();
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
      ctx.setDeviceCheckOpen(true);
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
      return feeds.refreshTests();
    } else if (id === 'testing.refreshTests') {
      setPanelOpen(true);
      setPanelTab('testing');
      return feeds.refreshTests();
    } else if (id === 'testing.runAll') {
      setPanelOpen(true);
      setPanelTab('testing');
      return feeds.refreshTests().then(async (items) => {
        const first = items[0];
        if (first) {
          await feeds.runOneTest(first.id);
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
    } else if (id === RESET_BUILDS_COMMAND_ID) {
      return resetBuildOverrides();
    } else if (id === 'workbench.action.selectTheme') {
      // With auto detect on, the picked theme would not show: Settings has both switches.
      if (getConfiguration('window.autoDetectColorScheme') === true) {
        ctx.openSettings('workbench.colorTheme');
      } else {
        selectTheme();
      }
    } else if (id === 'workbench.action.openSettings') {
      // VS Code's openSettings takes the search query as its first argument.
      ctx.openSettings(typeof args[0] === 'string' ? args[0] : '');
    } else if (VIEW_ACTIVITIES[id]) {
      setActiveActivity(VIEW_ACTIVITIES[id]);
      setSidebarOpen(true);
    } else if (id === 'workbench.action.toggleSidebarVisibility') {
      setSidebarOpen(!ctx.sidebarOpen);
    } else if (id === 'workbench.action.togglePanel') {
      setPanelOpen(!ctx.panelOpen);
    } else if (id === 'editor.action.toggleMinimap') {
      setUserSetting('editor.minimap.enabled', getConfiguration('editor.minimap.enabled') !== true);
    } else if (id === 'workbench.action.zoomIn' || id === 'workbench.action.zoomOut' || id === 'workbench.action.zoomReset') {
      zoomTo(id === 'workbench.action.zoomReset' ? null : id === 'workbench.action.zoomIn' ? 1 : -1);
    } else if (id === 'workbench.action.toggleAutoSave') {
      setUserSetting('files.autoSave', autoSaveMode() === 'off' ? 'afterDelay' : 'off');
    } else if (id === 'workbench.action.terminal.runActiveFile') {
      return ctx.onRunActive();
    } else if (id === 'brcode.renameFile' || id === 'brcode.copyFile' || id === 'brcode.deleteFile') {
      ctx.fileAction(id === 'brcode.renameFile' ? 'rename' : id === 'brcode.copyFile' ? 'copy' : 'delete');
    } else if (id === 'brcode.statusBarItems') {
      ctx.openStatusItems();
    } else if (id === CUSTOMIZE_KEYS_COMMAND_ID) {
      ctx.openCustomizeKeys();
    } else if (id === 'brcode.openLicenses') {
      ctx.openLicenses();
    } else if (id === DOCUMENTATION_COMMAND_ID) {
      return ctx.openGuide();
    } else if (id === COPY_GUIDE_COMMAND_ID) {
      return copyGuideForChat().then(setStatus);
    } else if (id === 'imagePreview.zoomIn' || id === 'imagePreview.zoomOut') {
      if (!zoomPicture(id === 'imagePreview.zoomIn' ? 1 : -1)) {
        setStatus('Open an image first');
      }
    } else if (id === 'workbench.action.browser.openExternal') {
      ctx.pageInBrowser();
    } else if (id === 'markdown.showPreview' || id === 'markdown.showSource' || id === 'markdown.togglePreview') {
      ctx.previewShown(id === 'markdown.togglePreview' ? undefined : id === 'markdown.showPreview');
    }
  };
  useKeyboardVisibility();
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
      bindCommand(cmd.id, async (args) => {
        return dispatchRef.current(cmd.id, args);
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
    // VS Code's id too: the editor's hold menu, Ctrl+Shift+P and the user's own shortcuts use it.
    for (const id of [SHOW_PALETTE_COMMAND_ID, 'workbench.action.showCommands']) {
      bindCommand(id, async () => {
        setPaletteQuery('');
        setPaletteOpen(true);
      });
    }
    contributeToggleCommand();
    contributeCustomizeCommand(async () => dispatchRef.current(CUSTOMIZE_KEYS_COMMAND_ID));
    return () => {
      setSaveBridge(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- binds once; dispatchRef and loadFileRef carry the latest closures
  }, []);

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

  const taskProps: ComponentProps<typeof TaskDialog> = {
    visible: taskOpen,
    tasks: taskChoices,
    onClose: () => setTaskOpen(false),
    onStart: (id) => void startWorkspaceTask(id),
  };
  const vsixProps: ComponentProps<typeof VsixDialog> = {
    visible: vsixOpen,
    error: vsixError,
    path: vsixPath,
    onPath: setVsixPath,
    onClose: () => setVsixOpen(false),
    onInstall: () => void installVsixFromOverlay(),
  };

  const symbolProps: ComponentProps<typeof SymbolDialog> = {
    visible: symbolOpen,
    query: symbolQuery,
    onQuery: (query) => void searchSymbols(query),
    hits: symbolHits,
    onClose: () => setSymbolOpen(false),
    onPick: (hit) => void pickSymbol(hit),
  };

  return {
    onToggleBreakpoint,
    taskProps,
    symbolProps,
    vsixProps,
    hoverProps: { text: hover, onClose: () => setHover(null) },
    codeActionProps: { actions: codeActionChoices, onClose: closeCodeActions },
    overlayOpen: vsixOpen || taskOpen || symbolOpen || codeActionChoices.length > 0 || !!hover,
  };
}
