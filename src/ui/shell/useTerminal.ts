/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useCallback, useEffect, useRef, useState, type ComponentProps, type MutableRefObject } from 'react';
import { write as ptyWrite } from '../../host/pty';
import { feedTerm, get, list, setVisible, subscribe } from '../../host/terminals';
import { getWorkspaceIdentity } from '../../host/workspace';
import { TERM_CHROME_HEIGHT, type PanelTabId } from '../layout';
import type { PanelHost } from '../panelHost';
import { releaseArmed, takeModifiers, useKeyboardState, type Stroke } from '../keyboard/controller';
import { terminalKeyBytes } from '../keyboard/deliver';
import {
  PROBE_LABEL,
  attachTerm,
  createScreen,
  createTermBind,
  nativeTerminal,
  onPanelMetrics,
  openTerm,
  ptySize,
  refreshTerm,
  restartTerm,
  screenText,
  submitTerm,
  type ProbeRun,
  type TermMode,
} from '../terminal';

type PanelTerminalProps = Pick<
  ComponentProps<typeof PanelHost>,
  | 'termCmd'
  | 'termLog'
  | 'onTermCmd'
  | 'onTermKey'
  | 'onRun'
  | 'termPlaceholder'
  | 'termNativeId'
  | 'termCtrlArmed'
  | 'termAltArmed'
  | 'termShiftArmed'
  | 'termLockedMods'
  | 'onTermCtrlUsed'
  | 'termCwd'
  | 'showRestart'
  | 'onRestart'
  | 'onNewTerminal'
>;

type Params = {
  width: number;
  panelHeight: number;
  /** Latest panel height for effects that must not re-run on every drag step. */
  panelHeightRef: MutableRefObject<{ height: number }>;
  panelOpen: boolean;
  panelTab: PanelTabId;
  workspaceUri: string | null;
  probe: ProbeRun;
  setStatus: (message: string) => void;
  setError: (message: string | null) => void;
};

/** The panel terminal: PTY session, screen text, line-mode input and sticky modifiers. */
export function useTerminal({
  width,
  panelHeight,
  panelHeightRef,
  panelOpen,
  panelTab,
  workspaceUri,
  probe,
  setStatus,
  setError,
}: Params) {
  const [termCmd, setTermCmd] = useState('');
  const [termLog, setTermLog] = useState('');
  const [termMode, setTermMode] = useState<TermMode>('idle');
  const [termSessionId, setTermSessionId] = useState<string | null>(null);
  const term = useRef(createTermBind());
  const termScreen = useRef(createScreen());
  // The attached terminal's buffer; `termScreen` holds the notes shown when there is none.
  const shownScreen = useCallback(
    () => (term.current.id === null ? undefined : get(term.current.id)?.screen) ?? termScreen.current,
    [],
  );
  const appendTerm = useCallback((text: string) => {
    const screen = shownScreen();
    feedTerm(screen, text);
    setTermLog(screenText(screen));
  }, [shownScreen]);
  const { modifiers } = useKeyboardState();
  const termBytes = (bytes: string) => {
    const session = term.current.session;
    if (term.current.mode === 'pty' && session) {
      void ptyWrite(session.id, bytes).catch(() => {});
    }
  };
  const syncTermView = useCallback(() => {
    refreshTerm(term.current);
    setTermMode(term.current.mode);
    setTermSessionId(term.current.session?.id ?? null);
    setTermLog(screenText(shownScreen()));
  }, [shownScreen]);
  const syncTermChrome = () => {
    syncTermView();
    if (term.current.mode === 'probe') {
      setStatus(PROBE_LABEL);
    }
  };

  /** A new user terminal in the view; the one it showed keeps running. */
  const openNew = async () => {
    Object.assign(term.current, createTermBind());
    try {
      // Latest height via the ref: a drag must not re-run the panel effect and race a second spawn.
      const rows = panelHeightRef.current.height - TERM_CHROME_HEIGHT;
      const note = await openTerm(term.current, ptySize(width, rows));
      if (note) {
        appendTerm(note);
      }
      syncTermChrome();
    } catch (err) {
      appendTerm(`${err instanceof Error ? err.message : String(err)}\n${PROBE_LABEL}\n`);
      syncTermChrome();
    }
  };

  useEffect(() => {
    if (!panelOpen || panelTab !== 'terminal' || term.current.mode !== 'idle') {
      return;
    }
    const shown = list().filter((entry) => !entry.hidden);
    const next = shown.find((entry) => entry.active) ?? shown[0];
    if (next) {
      attachTerm(term.current, next.id);
      syncTermView();
      return;
    }
    void openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new spawn only on panel, workspace or width change
  }, [panelOpen, panelTab, workspaceUri, width, appendTerm]);

  // Every bind change re-renders, so this follows the shown terminal.
  useEffect(() => {
    setVisible(panelOpen && panelTab === 'terminal' ? term.current.id : null);
  });

  // The panel shows the active terminal. Output re-renders only while it is visible.
  useEffect(() => {
    const visible = panelOpen && panelTab === 'terminal';
    if (visible) {
      syncTermView();
    }
    return subscribe((event) => {
      if (event.type === 'active' && event.id !== term.current.id) {
        attachTerm(term.current, event.id);
        syncTermView();
      } else if (event.id === term.current.id && (event.type !== 'output' || visible)) {
        syncTermView();
      }
    });
  }, [panelOpen, panelTab, syncTermView]);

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

  const runTerm = async () => {
    const cmd = termCmd;
    setTermCmd('');
    try {
      const extra = await submitTerm(term.current, cmd, {
        size: ptySize(width, panelHeight - TERM_CHROME_HEIGHT),
        probe,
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

  // Sticky Ctrl and Alt: the next character typed into the terminal input goes to the shell with them.
  const onTermCmd = (next: string) => {
    const held = modifiers.ctrl !== 'off' || modifiers.alt !== 'off';
    if (held && next.length === termCmd.length + 1 && next.startsWith(termCmd)) {
      const mods = takeModifiers();
      termBytes(terminalKeyBytes(next.slice(-1), mods));
      return;
    }
    setTermCmd(next);
  };

  // Extra-keys strokes while the line-mode input has the focus.
  const onTermKey = ({ key, mods, text }: Stroke) => {
    if (key === 'Tab' && !mods.length && !text) {
      // ponytail: line-mode input; Tab hands the typed prefix to the shell for completion.
      termBytes(`${termCmd}\t`);
      setTermCmd('');
    } else if ((text || key.length === 1) && !mods.includes('ctrl') && !mods.includes('alt')) {
      setTermCmd((cmd) => cmd + (mods.includes('shift') && key.length === 1 ? key.toUpperCase() : key));
    } else {
      termBytes(terminalKeyBytes(key, mods, text));
    }
  };
  const termNativeId = termSessionId && nativeTerminal() ? termSessionId : null;

  const onRestartTerm = async () => {
    try {
      const note = await restartTerm(term.current, ptySize(width, panelHeight - TERM_CHROME_HEIGHT));
      termScreen.current = createScreen();
      if (note) {
        appendTerm(note);
      }
      syncTermChrome();
    } catch (err) {
      termScreen.current = createScreen();
      appendTerm(err instanceof Error ? err.message : String(err));
      syncTermChrome();
    }
  };

  /** Show a terminal that a task or run started. */
  const attach = (id: number) => {
    attachTerm(term.current, id);
    syncTermChrome();
  };
  const resize = () => void onPanelMetrics(term.current, width, panelHeight - TERM_CHROME_HEIGHT);

  const panelProps: PanelTerminalProps = {
    termCmd,
    termLog,
    onTermCmd,
    onTermKey,
    onRun: () => void runTerm(),
    termPlaceholder: termMode === 'probe' ? PROBE_LABEL : '',
    termNativeId,
    termCtrlArmed: modifiers.ctrl !== 'off',
    termAltArmed: modifiers.alt !== 'off',
    termShiftArmed: modifiers.shift !== 'off',
    termLockedMods:
      (modifiers.ctrl === 'locked' ? 1 : 0) | (modifiers.alt === 'locked' ? 2 : 0) | (modifiers.shift === 'locked' ? 4 : 0),
    onTermCtrlUsed: releaseArmed,
    termCwd: term.current.session?.cwd ?? getWorkspaceIdentity()?.posixRoot ?? '',
    showRestart: termMode === 'exited',
    onRestart: () => void onRestartTerm(),
    onNewTerminal: openNew,
  };

  return {
    panelProps,
    attach,
    resize,
    termNativeId,
  };
}
