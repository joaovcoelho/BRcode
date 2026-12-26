/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getConfiguration} from '../host/configuration';
import {FileError} from '../host/files';
import {resize, write, type TerminalSessionDTO} from '../host/pty';
import {create, get, kill, setActive} from '../host/terminals';
import {getWorkspaceIdentity} from '../host/workspace';

export const PROBE_LABEL =
  'PTY fallback. Spawn failed; cwd is the app files dir, not the workspace.';

const COL_PX = 8;
const ROW_PX = 16;

export type TermMode = 'idle' | 'pty' | 'exited' | 'probe';

export type TermBind = {
  /** Registry id of the attached terminal. */
  id: number | null;
  /** Its native session: `session.id` is the entry's ptyId. */
  session: TerminalSessionDTO | null;
  mode: TermMode;
  cols: number;
  rows: number;
};

export {
  SCROLLBACK,
  commandEndSync,
  createScreen,
  feedScreen,
  formatPtyEvent,
  screenText,
} from '../host/terminals';

export type ProbeRun = (command: string) => Promise<{stdout: string; stderr?: string}>;

export function createTermBind(): TermBind {
  return {id: null, session: null, mode: 'idle', cols: 0, rows: 0};
}

export function ptySize(windowWidth: number, panelHeight: number): {cols: number; rows: number} {
  return {
    cols: Math.max(1, Math.floor(windowWidth / COL_PX)),
    rows: Math.max(1, Math.floor(panelHeight / ROW_PX)),
  };
}

export async function openTerm(
  bind: TermBind,
  size: {cols: number; rows: number},
): Promise<string> {
  refreshTerm(bind);
  if (bind.mode === 'pty' && bind.session) {
    return '';
  }
  const identity = getWorkspaceIdentity();
  if (!identity) {
    bind.mode = 'probe';
    bind.session = null;
    return `${PROBE_LABEL}\n`;
  }
  try {
    // The ended shell this one replaces.
    if (bind.id !== null) {
      await kill(bind.id, {activateNeighbour: false});
      refreshTerm(bind);
    }
    const entry = await create({
      cwd: identity.posixRoot,
      cols: size.cols,
      rows: size.rows,
    });
    attachTerm(bind, entry.id);
    bind.cols = size.cols;
    bind.rows = size.rows;
    return '';
  } catch (err) {
    bind.mode = 'probe';
    bind.session = null;
    return `${formatBindError(err)}\n${PROBE_LABEL}\n`;
  }
}

export async function submitTerm(
  bind: TermBind,
  line: string,
  opts: {size: {cols: number; rows: number}; probe?: ProbeRun},
): Promise<string> {
  const text = line.endsWith('\n') ? line : `${line}\n`;
  refreshTerm(bind);
  if (bind.mode === 'exited' || bind.mode === 'idle') {
    const note = await openTerm(bind, opts.size);
    // openTerm mutates bind.mode; widen past the narrowing above.
    if ((bind.mode as TermMode) !== 'pty') {
      return note + (await runProbe(bind, line, opts.probe));
    }
  }
  if (bind.mode === 'pty' && bind.session) {
    await write(bind.session.id, text);
    return '';
  }
  return runProbe(bind, line, opts.probe);
}

export async function resizeTerm(
  bind: TermBind,
  size: {cols: number; rows: number},
): Promise<void> {
  if (bind.mode !== 'pty' || !bind.session) {
    return;
  }
  if (bind.cols === size.cols && bind.rows === size.rows) {
    return;
  }
  await resize(bind.session.id, size.cols, size.rows);
  bind.cols = size.cols;
  bind.rows = size.rows;
}

/**
 * T1: Termux's TerminalView renders the PTY by default.
 * `"brcode.terminal.renderer": "line"` keeps the line-mode renderer as an escape hatch.
 */
export function nativeTerminal(): boolean {
  try {
    return getConfiguration('brcode.terminal.renderer') !== 'line';
  } catch {
    return true;
  }
}

export function onPanelMetrics(
  bind: TermBind,
  windowWidth: number,
  panelHeight: number,
): Promise<void> {
  // The native view sizes the PTY from its own font metrics; a JS estimate would fight it.
  if (nativeTerminal()) {
    return Promise.resolve();
  }
  return resizeTerm(bind, ptySize(windowWidth, panelHeight));
}

export async function restartTerm(
  bind: TermBind,
  size: {cols: number; rows: number},
): Promise<string> {
  if (bind.id !== null) {
    await kill(bind.id, {activateNeighbour: false});
  }
  refreshTerm(bind);
  bind.mode = 'idle';
  return openTerm(bind, size);
}

/** Points the view at a registry terminal; the one it showed keeps running. */
export function attachTerm(bind: TermBind, id: number): void {
  const entry = get(id);
  if (!entry) {
    return;
  }
  bind.id = id;
  bind.session = {id: entry.ptyId, title: entry.name, cwd: entry.cwd};
  bind.mode = entry.exitCode === undefined ? 'pty' : 'exited';
  // Forces the next onPanelMetrics to size the session to the panel.
  bind.cols = 0;
  bind.rows = 0;
  setActive(id);
}

/** Brings the bind up to date after its terminal ended or was closed. */
export function refreshTerm(bind: TermBind): void {
  if (bind.id === null) {
    return;
  }
  const entry = get(bind.id);
  if (!entry) {
    Object.assign(bind, createTermBind());
  } else if (entry.exitCode !== undefined) {
    bind.mode = 'exited';
  }
}

function formatBindError(err: unknown): string {
  if (err instanceof FileError) {
    return `${err.code}: ${err.message}`;
  }
  return err instanceof Error ? err.message : String(err);
}

async function runProbe(bind: TermBind, line: string, probe?: ProbeRun): Promise<string> {
  bind.mode = 'probe';
  if (!probe) {
    return `${PROBE_LABEL}\n`;
  }
  try {
    const result = await probe(line.replace(/\n$/, ''));
    const extra = result.stderr ? `\n${result.stderr}` : '';
    return `$ ${line.replace(/\n$/, '')}\n${result.stdout}${extra}\n${PROBE_LABEL}\n`;
  } catch (err) {
    return `$ ${line.replace(/\n$/, '')}\n${formatBindError(err)}\n${PROBE_LABEL}\n`;
  }
}
