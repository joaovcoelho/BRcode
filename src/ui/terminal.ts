/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getConfiguration} from '../host/configuration';
import {FileError} from '../host/files';
import {
  kill,
  read,
  resize,
  spawn,
  write,
  type PtyEvent,
  type TerminalSessionDTO,
} from '../host/pty';
import {syncPosix} from '../host/mirror';
import {getWorkspaceIdentity} from '../host/workspace';

export const PROBE_LABEL =
  'PTY fallback. Spawn failed; cwd is the app files dir, not the workspace.';

const COL_PX = 8;
const ROW_PX = 16;

export type TermMode = 'idle' | 'pty' | 'exited' | 'probe';

export type TermBind = {
  session: TerminalSessionDTO | null;
  mode: TermMode;
  cols: number;
  rows: number;
};

export type ProbeRun = (command: string) => Promise<{stdout: string; stderr?: string}>;

export function createTermBind(): TermBind {
  return {session: null, mode: 'idle', cols: 0, rows: 0};
}

export function ptySize(windowWidth: number, panelHeight: number): {cols: number; rows: number} {
  return {
    cols: Math.max(1, Math.floor(windowWidth / COL_PX)),
    rows: Math.max(1, Math.floor(panelHeight / ROW_PX)),
  };
}

export function formatPtyEvent(event: PtyEvent): string {
  if (event.type === 'data') {
    return event.bytes;
  }
  if (event.type === 'exit') {
    return `\n[exit ${event.code}]\n`;
  }
  return `\n[error ${event.message}]\n`;
}

export async function openTerm(
  bind: TermBind,
  size: {cols: number; rows: number},
): Promise<string> {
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
    bind.session = await spawn({
      cwd: identity.posixRoot,
      cols: size.cols,
      rows: size.rows,
    });
    bind.mode = 'pty';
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

export async function pumpTerm(bind: TermBind): Promise<PtyEvent | null> {
  if (bind.mode !== 'pty' || !bind.session) {
    return null;
  }
  const id = bind.session.id;
  let event: PtyEvent;
  try {
    event = await read(id);
  } catch (err) {
    event = {type: 'error', message: formatBindError(err)};
  }
  // attachTerm swapped in a new session (and killed this one) while the read was in flight.
  if (bind.session?.id !== id) {
    return null;
  }
  if (event.type === 'exit' || event.type === 'error') {
    bind.mode = 'exited';
  }
  return event;
}

/** ponytail: poll host read(); native has no event bus yet. */
export function startPump(bind: TermBind, onEvent: (event: PtyEvent) => void): () => void {
  let cancelled = false;
  const loop = async () => {
    while (!cancelled && bind.mode === 'pty' && bind.session) {
      const event = await pumpTerm(bind);
      if (!event) {
        return;
      }
      if (cancelled) {
        // read() already consumed these bytes (and an exit for good): deliver them, then stop.
        if (event.type !== 'data' || event.bytes) {
          onEvent(event);
        }
        return;
      }
      if (event.type === 'data' && !event.bytes) {
        await new Promise<void>(resolve => setTimeout(resolve, 50));
        continue;
      }
      onEvent(event);
      if (event.type === 'exit' || event.type === 'error') {
        return;
      }
    }
  };
  void loop();
  return () => {
    cancelled = true;
  };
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
  if (bind.session) {
    try {
      await kill(bind.session.id);
    } catch {
      // session already gone
    }
  }
  bind.session = null;
  bind.mode = 'idle';
  bind.cols = 0;
  bind.rows = 0;
  return openTerm(bind, size);
}

export function attachTerm(bind: TermBind, session: TerminalSessionDTO): void {
  if (bind.session && bind.session.id !== session.id) {
    void kill(bind.session.id).catch(() => {});
  }
  bind.session = session;
  bind.mode = 'pty';
  // Forces the next onPanelMetrics to size the new session to the panel.
  bind.cols = 0;
  bind.rows = 0;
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

// ---- Line-mode renderer (KTD6) --------------------------------------------

export const SCROLLBACK = 5000;
const COMMAND_END = '633;D';
/** BRcode-private: `ESC ] 7777 ; open ; <url> BEL`, written by the xdg-open shim (brcode-node-preload.cjs). */
const OPEN_URL = '7777;open;';

/** Finished lines plus the line under the cursor; `pending` holds an escape split across reads. */
export type TermScreen = {lines: string[]; cur: string; col: number; pending: string};

export function createScreen(): TermScreen {
  return {lines: [], cur: '', col: 0, pending: ''};
}

/**
 * Appends PTY output. Strips CSI/OSC/other escapes, applies \r, \b, erase-line and clear-screen.
 * ponytail: no cursor addressing; full-screen apps (vi, top) render as garbage until a real emulator.
 */
export function feedScreen(
  s: TermScreen,
  chunk: string,
  onCommandEnd?: () => void,
  onOpenUrl?: (url: string) => void,
): void {
  const text = s.pending + chunk;
  s.pending = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\x1b') {
      const end = escapeEnd(text, i);
      if (end < 0) {
        s.pending = text.slice(i);
        return;
      }
      applyEscape(s, text.slice(i, end), onCommandEnd, onOpenUrl);
      i = end;
      continue;
    }
    if (ch === '\n') {
      s.lines.push(s.cur);
      if (s.lines.length >= SCROLLBACK) {
        s.lines.splice(0, s.lines.length - SCROLLBACK + 1);
      }
      s.cur = '';
      s.col = 0;
    } else if (ch === '\r') {
      s.col = 0;
    } else if (ch === '\b') {
      s.col = Math.max(0, s.col - 1);
    } else if (ch === '\t') {
      put(s, ' '.repeat(8 - (s.col % 8)));
    } else if (ch >= ' ' && ch !== '\x7f') {
      let j = i + 1;
      while (j < text.length && text[j] >= ' ' && text[j] !== '\x7f') {
        j++;
      }
      put(s, text.slice(i, j));
      i = j;
      continue;
    }
    i++;
  }
}

export function screenText(s: TermScreen): string {
  return s.lines.length ? `${s.lines.join('\n')}\n${s.cur}` : s.cur;
}

/** OSC 633;D handler: one syncPosix per burst of commands, 1 s after the last (KTD23). */
export function commandEndSync(delayMs = 1000): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return () => {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      timer = null;
      syncPosix().catch(() => {});
    }, delayMs);
  };
}

function put(s: TermScreen, run: string): void {
  s.cur = s.cur.slice(0, s.col).padEnd(s.col, ' ') + run + s.cur.slice(s.col + run.length);
  s.col += run.length;
}

/** Index just past the escape starting at i, or -1 when it is cut off by the chunk end. */
function escapeEnd(text: string, i: number): number {
  const kind = text[i + 1];
  if (kind === undefined) {
    return -1;
  }
  if (kind === '[') {
    for (let j = i + 2; j < text.length; j++) {
      const c = text.charCodeAt(j);
      if (c >= 0x40 && c <= 0x7e) {
        return j + 1;
      }
    }
    return -1;
  }
  if (kind === ']') {
    for (let j = i + 2; j < text.length; j++) {
      if (text[j] === '\x07') {
        return j + 1;
      }
      if (text[j] === '\x1b' && text[j + 1] === '\\') {
        return j + 2;
      }
    }
    return -1;
  }
  // Charset designators (ESC ( B) take one more byte; everything else is two bytes.
  if ('()*+'.includes(kind)) {
    return i + 3 <= text.length ? i + 3 : -1;
  }
  return i + 2;
}

function applyEscape(s: TermScreen, seq: string, onCommandEnd?: () => void, onOpenUrl?: (url: string) => void): void {
  if (seq[1] === ']') {
    const body = seq.endsWith('\x07') ? seq.slice(2, -1) : seq.slice(2, -2);
    if (body === COMMAND_END) {
      onCommandEnd?.();
    } else if (body.startsWith(OPEN_URL)) {
      onOpenUrl?.(body.slice(OPEN_URL.length));
    }
    return;
  }
  if (seq[1] !== '[') {
    return;
  }
  const final = seq[seq.length - 1];
  const arg = seq.slice(2, -1);
  if (final === 'J' && (arg === '2' || arg === '3')) {
    s.lines = [];
    s.cur = '';
    s.col = 0;
  } else if (final === 'K' && (arg === '' || arg === '0')) {
    s.cur = s.cur.slice(0, s.col);
  }
}
