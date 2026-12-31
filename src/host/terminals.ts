/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Every terminal session, shown or hidden. Each live one is drained by its own read pump, so
// mirror sync, open-URL requests and the exit code work without a view attached.

import {DeviceEventEmitter} from 'react-native';
import {kill as ptyKill, read, resize as ptyResize, spawn, write as ptyWrite, type PtyEvent, type PtySpawnDTO} from './pty';

export type TerminalEntry = {
  id: number;
  /** Native session id, for view, write, read and resize. */
  ptyId: string;
  pid: number;
  cwd: string;
  name: string;
  /** Set means an extension owns the terminal. */
  extHostTerminalId?: string;
  kind: 'pty' | 'virtual';
  hidden: boolean;
  active: boolean;
  /** Set once the session ended; -1 when reading it failed. */
  exitCode?: number;
  /** Run and Tasks entries, which `replace` may kill. */
  replaceable: boolean;
  /** Line-mode renderer buffer, capped at SCROLLBACK lines. */
  screen: TermScreen;
};

export type TerminalOptions = Partial<PtySpawnDTO> & {
  name?: string;
  extHostTerminalId?: string;
  hidden?: boolean;
  replaceable?: boolean;
};

/** `show` and `hide` ask the UI to open the panel on the entry, or to close it. */
export type TerminalEvent =
  | {type: 'open' | 'active' | 'show' | 'hide' | 'output' | 'rename'; id: number}
  | {type: 'close'; id: number; entry: TerminalEntry; reason: number}
  | {type: 'exit'; id: number; code: number};

/** vendor TerminalExitReason. */
export const EXIT_SHUTDOWN = 1;
export const EXIT_PROCESS = 2;
export const EXIT_USER = 3;
export const EXIT_EXTENSION = 4;

const POLL_MS = 50;
const IDLE_POLL_MS = 1000;

const entries = new Map<number, TerminalEntry>();
const listeners = new Set<(event: TerminalEvent) => void>();
let lastId = 0;
let replacing: Promise<unknown> = Promise.resolve();
let visibleId: number | null = null;
/** Ends a pump's idle sleep early. */
const wakers = new Map<number, () => void>();
/** Sessions native reported output for since their last read began. */
const unread = new Set<string>();

// Timers stop while the app is in the background: native's event is what reads a terminal then.
DeviceEventEmitter.addListener('brcodeOutput', (ptyId: string) => {
  const entry = list().find(e => e.ptyId === ptyId);
  if (entry) {
    unread.add(ptyId);
    wakers.get(entry.id)?.();
  }
});

export function subscribe(listener: (event: TerminalEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(event: TerminalEvent): void {
  listeners.forEach(listener => listener(event));
}

export function get(id: number): TerminalEntry | undefined {
  return entries.get(id);
}

export function list(): TerminalEntry[] {
  return [...entries.values()];
}

export async function create(options: TerminalOptions = {}): Promise<TerminalEntry> {
  const {name, extHostTerminalId, hidden = false, replaceable = false, ...dto} = options;
  const session = await spawn(dto);
  const entry: TerminalEntry = {
    id: ++lastId,
    ptyId: session.id,
    pid: session.pid,
    cwd: session.cwd,
    name: replaceable && name ? name : uniqueName(name ?? (extHostTerminalId ? session.title : undefined)),
    extHostTerminalId,
    kind: 'pty',
    hidden,
    active: false,
    replaceable,
    screen: createScreen(),
  };
  entries.set(entry.id, entry);
  emit({type: 'open', id: entry.id});
  pump(entry);
  return entry;
}

/** User terminals are "Terminal N", lowest free; a given name gets " (2)" on a clash. */
function uniqueName(name: string | undefined): string {
  const taken = new Set(list().map(entry => entry.name));
  let n = name === undefined ? 1 : 2;
  let candidate = name ?? 'Terminal 1';
  while (taken.has(candidate)) {
    candidate = name === undefined ? `Terminal ${++n}` : `${name} (${n++})`;
  }
  return candidate;
}

/** Kills the Run or Task entry of that name and starts a fresh one. Queued, so two quick runs leave one. */
export function replace(name: string, options: TerminalOptions = {}): Promise<TerminalEntry> {
  const next = replacing.then(async () => {
    for (const old of list()) {
      if (old.replaceable && old.name === name) {
        await kill(old.id, {activateNeighbour: false});
      }
    }
    return create({...options, name, replaceable: true});
  });
  replacing = next.catch(() => {});
  return next;
}

export async function write(id: number, bytes: string): Promise<void> {
  const entry = entries.get(id);
  if (entry) {
    await ptyWrite(entry.ptyId, bytes);
  }
}

// shortcut: a shell that needs longer than this for its first prompt shows the line twice again.
const PROMPT_WAIT_MS = 2000;

/** Types a command once the shell shows its prompt: typed earlier, the TTY echoes it and the shell prints it again. */
export async function writeAtPrompt(id: number, bytes: string): Promise<void> {
  const entry = entries.get(id);
  if (entry && entry.exitCode === undefined && !entry.screen.cur) {
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        off();
        resolve();
      };
      const timer = setTimeout(done, PROMPT_WAIT_MS);
      const off = subscribe(event => {
        if (event.id === id && (event.type !== 'output' || entry.screen.cur)) {
          done();
        }
      });
    });
  }
  await write(id, bytes);
}

export async function resize(id: number, cols: number, rows: number): Promise<void> {
  const entry = entries.get(id);
  if (entry && entry.exitCode === undefined) {
    await ptyResize(entry.ptyId, cols, rows);
  }
}

export async function kill(id: number, {reason = EXIT_USER, activateNeighbour = true} = {}): Promise<void> {
  const entry = entries.get(id);
  if (!entry) {
    return;
  }
  if (entry.active && activateNeighbour) {
    const shown = list().filter(other => !other.hidden);
    const at = shown.indexOf(entry);
    const next = shown[at + 1] ?? shown[at - 1];
    // Before the delete, so the view moves to the neighbour and never goes blank.
    if (at >= 0 && next) {
      setActive(next.id);
    }
  }
  entries.delete(id);
  emit({type: 'close', id, entry, reason});
  try {
    await ptyKill(entry.ptyId);
  } catch {
    // session already gone
  }
}

export function rename(id: number, name: string): void {
  const entry = entries.get(id);
  if (entry) {
    entry.name = name;
    emit({type: 'rename', id});
  }
}

export function setActive(id: number): void {
  if (!entries.has(id) || entries.get(id)!.active) {
    return;
  }
  entries.forEach(entry => {
    entry.active = entry.id === id;
  });
  emit({type: 'active', id});
}

export function show(id: number): void {
  const entry = entries.get(id);
  if (!entry) {
    return;
  }
  entry.hidden = false;
  setActive(id);
  emit({type: 'show', id});
}

export function hide(id: number): void {
  if (entries.get(id)?.active) {
    emit({type: 'hide', id});
  }
}

/** The terminal on screen in an open panel, or null. It is polled at full rate. */
export function setVisible(id: number | null): void {
  if (id !== visibleId) {
    visibleId = id;
    if (id !== null) {
      wakers.get(id)?.();
    }
  }
}

function idle(id: number, ms: number): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      wakers.delete(id);
      resolve();
    };
    const timer = setTimeout(done, ms);
    wakers.set(id, done);
  });
}

async function pump(entry: TerminalEntry): Promise<void> {
  let delay = POLL_MS;
  while (entries.get(entry.id) === entry) {
    let event: PtyEvent;
    unread.delete(entry.ptyId);
    try {
      event = await read(entry.ptyId);
    } catch (err) {
      event = {type: 'error', message: err instanceof Error ? err.message : String(err)};
    }
    // Killed while the read was in flight.
    if (entries.get(entry.id) !== entry) {
      return;
    }
    if (event.type === 'data') {
      if (!event.bytes) {
        // The event can arrive between the read and here.
        if (unread.has(entry.ptyId)) {
          continue;
        }
        await idle(entry.id, delay);
        delay = visibleId === entry.id ? POLL_MS : Math.min(delay * 2, IDLE_POLL_MS);
        continue;
      }
      delay = POLL_MS;
      feedTerm(entry.screen, event.bytes);
      emit({type: 'output', id: entry.id});
      continue;
    }
    entry.exitCode = event.type === 'exit' ? event.code : -1;
    feedTerm(entry.screen, formatPtyEvent(event));
    if (event.type === 'exit') {
      onCommandEnd();
    }
    emit({type: 'exit', id: entry.id, code: entry.exitCode});
    return;
  }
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

// ---- Line-mode renderer (KTD6) --------------------------------------------

export const SCROLLBACK = 5000;
const COMMAND_END = '633;D';
/** BRcode-private: `ESC ] 7777 ; open ; <url> BEL`, written by the xdg-open shim (brcode-node-preload.cjs). */
const OPEN_URL = '7777;open;';

/** Finished lines plus the line under the cursor; `pending` holds an escape split across reads. */
export type TermScreen = {lines: string[]; cur: string; col: number; pending: string; /** A line ended after the last prompt: a command runs. */ command?: boolean};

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
      s.command = true;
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
      // Lazy: './mirror' loads native specs that boot-time importers must not need.
      const {syncPosix} = require('./mirror') as typeof import('./mirror');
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
      s.command = false;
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

const onCommandEnd = commandEndSync();

/** feedScreen with the marker handlers: command end syncs the mirror, open-URL asks the user. */
export function feedTerm(screen: TermScreen, text: string): void {
  feedScreen(screen, text, onCommandEnd, url => {
    const {openInBrowser} = require('./browserLink') as typeof import('./browserLink');
    openInBrowser(url).catch(() => {});
  });
}

// ---- Extension terminals (vscode.window.createTerminal) --------------------

type Send = (event: {type: string} & Record<string, unknown>) => void;

const MAX_EXTENSION_TERMINALS = 20;
/** Extension terminals still spawning; they count against the cap before they have an entry. */
let spawningForExtensions = 0;
let disconnect: (() => void) | undefined;
let warnedShell = false;
/** Bumped when the ext host goes away, so a spawn still in flight does not outlive it. */
let hostGeneration = 0;

/** R8: extension terminals end with their extension host; user terminals stay. */
export function killExtensionTerminals(): void {
  hostGeneration++;
  disconnect?.();
  for (const entry of list()) {
    if (entry.extHostTerminalId) {
      kill(entry.id, {reason: EXIT_SHUTDOWN}).catch(() => {});
    }
  }
}

const describeEntry = ({id, name, pid, cwd, extHostTerminalId, hidden}: TerminalEntry) => ({
  id, name, pid, cwd, extHostTerminalId, hideFromUser: hidden,
});

/**
 * Call on every ext host ready: replays the live entries to the new sidecar, then forwards what the
 * extension host cannot know by itself. Extension entries are announced by the sidecar when created.
 */
export function connectTerminals(send: Send): void {
  disconnect?.();
  const out = (body: Record<string, unknown>) => send({type: 'terminalEvent', ...body});
  const live = list().filter(entry => entry.exitCode === undefined);
  out({kind: 'replay', terminals: live.map(describeEntry), active: live.find(entry => entry.active)?.id ?? null});
  disconnect = subscribe(event => {
    if (event.type === 'close') {
      if (event.entry.active) {
        out({kind: 'active', id: null});
      }
      // An ended process was already reported closed.
      if (event.entry.exitCode === undefined) {
        out({kind: 'closed', id: event.id, reason: event.reason});
      }
      return;
    }
    const entry = entries.get(event.id);
    if (!entry) {
      return;
    }
    if (event.type === 'open' && !entry.extHostTerminalId) {
      out({kind: 'opened', terminal: describeEntry(entry)});
    } else if (event.type === 'active') {
      out({kind: 'active', id: entry.exitCode === undefined ? entry.id : null});
    } else if (event.type === 'rename') {
      out({kind: 'rename', id: entry.id, name: entry.name});
    } else if (event.type === 'exit') {
      if (entry.active) {
        out({kind: 'active', id: null});
      }
      out({kind: 'closed', id: entry.id, exitCode: event.code < 0 ? undefined : event.code, reason: EXIT_PROCESS});
    }
  });
}

const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value : typeof value === 'string' ? [value] : []).filter(v => typeof v === 'string');

/** A string path or a file Uri; the native spawn confines it. */
function cwdPath(cwd: unknown): string | undefined {
  if (cwd === undefined || cwd === null || cwd === '') {
    return undefined;
  }
  if (typeof cwd === 'string') {
    return cwd;
  }
  const uri = cwd as {scheme?: unknown; path?: unknown};
  if (uri.scheme !== 'file' || typeof uri.path !== 'string') {
    throw new Error('the cwd is not a local file');
  }
  return uri.path;
}

// Android's own shell, which the Play policy allows.
const SYSTEM_SHELLS = ['/system/bin/sh', '/bin/sh'];

// The system linker would run a downloaded program: named as the program, or in command position in a line.
const LINKER = /^(\/(system|apex)\/\S*\/)?linker(64)?$/;
const LINKER_IN_LINE = /(^|[;&|(]\s*|\bexec\s+)linker(64)?\s+\S|\/(system|apex)\/\S*\/linker(64)?\s+\S/;
const MARKER = 'BRCODE_NATIVE_BLOCKED\n';

/** Whether vsix-unpack.js put its marker here in place of an extension's native program. */
async function isMarker(path: string): Promise<boolean> {
  const {extensionsDir} = (require('../core/extHost') as typeof import('../core/extHost')).extHostDirs();
  if (!path.startsWith(`${extensionsDir}/`)) {
    return false;
  }
  const fs = (require('../../specs/NativeBRCoreFS') as typeof import('../../specs/NativeBRCoreFS')).default;
  // The size first: a downloaded file can be hundreds of MB.
  const stat = await fs.mirrorStat(extensionsDir, path.slice(extensionsDir.length + 1)).catch(() => null);
  return stat?.size === MARKER.length && (await fs.posixReadText(path).catch(() => null)) === MARKER;
}

/**
 * Play: an extension's terminal may not be a way to run native code. Only its shell path and arguments are
 * looked at; text typed or sent into a shell later is not.
 */
async function refuseNative(shellPath: string, args: string[]): Promise<void> {
  let refused = LINKER.test(shellPath) ? shellPath : args.find(arg => LINKER_IN_LINE.test(arg));
  for (const word of [shellPath, ...args.flatMap(arg => arg.split(/[\s;&|()'"]+/))]) {
    if (!refused && (await isMarker(word))) {
      refused = word;
    }
  }
  if (refused) {
    throw new Error(`BRCODE_NATIVE_BLOCKED: the Google Play edition does not start native programs that were not part of the app (${refused})`);
  }
}

/** Full flavor runs a custom shell through bash (brexec and PATH apply); play only runs bundled ones and Android's. */
async function shellOptions(shell: unknown, args: string[]): Promise<Partial<PtySpawnDTO>> {
  const shellPath = typeof shell === 'string' ? shell : '';
  // Lazy: these load native specs that boot-time importers must not need.
  const {capabilities} = require('./app') as typeof import('./app');
  if (capabilities().loader) {
    return shellPath ? {args: ['-c', 'exec "$0" "$@"', shellPath, ...args], strictShell: true} : {args};
  }
  await refuseNative(shellPath, args);
  if (!shellPath) {
    return {args};
  }
  const app = require('../../specs/NativeBRCoreApp') as typeof import('../../specs/NativeBRCoreApp');
  const {appRoot, nativeLibDir} = app.default.appDirs();
  const bundled = shellPath.startsWith(`${appRoot}/bin/`) || shellPath.startsWith(`${nativeLibDir}/`);
  if (SYSTEM_SHELLS.includes(shellPath) || (bundled && !shellPath.split('/').includes('..'))) {
    return {shell: shellPath, args, strictShell: true};
  }
  if (!warnedShell) {
    warnedShell = true;
    const {showMessage} = require('./messages') as typeof import('./messages');
    void showMessage({severity: 1, extensionName: 'Terminal', message: `This edition runs only its own shells and /system/bin/sh. ${shellPath} was not started; the default shell runs instead.`});
  }
  // Args written for another program must not reach bash.
  return {args: []};
}

/**
 * The sidecar's terminalCreate. A failure is answered, not thrown: the extension host needs an id to
 * open and close the terminal it already lists.
 */
export async function createExtensionTerminal(
  request: unknown,
  trusted: boolean,
): Promise<{id: number; name: string; pid?: number; error?: string}> {
  const r = (request ?? {}) as Record<string, unknown>;
  if (typeof r.extHostTerminalId !== 'string' || !r.extHostTerminalId) {
    throw new Error('terminalCreate: no terminal id');
  }
  const name = typeof r.name === 'string' && r.name ? r.name : undefined;
  const generation = hostGeneration;
  try {
    if (!trusted) {
      throw new Error('the workspace is not trusted');
    }
    // Before the count below: nothing may be awaited between it and spawningForExtensions++.
    const shell = await shellOptions(r.shellPath, strings(r.shellArgs));
    // Exited tabs keep their session and replay buffer until closed, so they count too.
    const open = list().filter(entry => entry.extHostTerminalId);
    if (open.length + spawningForExtensions >= MAX_EXTENSION_TERMINALS) {
      throw new Error(`${MAX_EXTENSION_TERMINALS} extension terminals are already open; close some first`);
    }
    const env: {[k: string]: string} = {};
    const unsetEnv: string[] = [];
    for (const [key, value] of Object.entries((r.env ?? {}) as Record<string, unknown>)) {
      if (typeof value === 'string') {
        env[key] = value;
      } else if (value === null) {
        unsetEnv.push(key);
      }
    }
    const options: TerminalOptions = {
      ...shell,
      cwd: cwdPath(r.cwd),
      anyCwdUnderFiles: true,
      env,
      unsetEnv,
      name,
      extHostTerminalId: r.extHostTerminalId,
      hidden: r.hideFromUser === true,
    };
    spawningForExtensions++;
    const entry = await create(options).finally(() => spawningForExtensions--);
    if (generation !== hostGeneration) {
      await kill(entry.id, {reason: EXIT_SHUTDOWN});
    }
    return {id: entry.id, name: entry.name, pid: entry.pid};
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const {showMessage} = require('./messages') as typeof import('./messages');
    showMessage({severity: 3, message: `Terminal failed to start: ${error}`}).catch(() => {});
    return {id: ++lastId, name: name ?? 'bash', error};
  }
}

/** The sidecar's calls on an existing terminal. */
export async function terminalRequest(
  action: 'write' | 'show' | 'hide' | 'dispose' | 'rename',
  request: unknown,
): Promise<void> {
  const {id, data, name} = (request ?? {}) as Record<string, unknown>;
  if (typeof id !== 'number') {
    throw new Error(`terminal ${action}: no id`);
  }
  if (action === 'write' && typeof data === 'string') {
    await write(id, data);
  } else if (action === 'show') {
    show(id);
  } else if (action === 'hide') {
    hide(id);
  } else if (action === 'dispose') {
    await kill(id, {reason: EXIT_EXTENSION});
  } else if (action === 'rename' && typeof name === 'string') {
    rename(id, name);
  }
}
