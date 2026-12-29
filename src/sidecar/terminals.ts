/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadTerminalService for PTY terminals. The app owns the sessions (src/host/terminals.ts):
// calls go out as hostRequest terminal*, its events come back as {type:'terminalEvent', kind, ...}.
// Semantics follow vendor mainThreadTerminalService.ts and terminalInstance.ts sendText.

type Json = Record<string, unknown>;
type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;

export type ExtHostTerminals = {
  $acceptTerminalOpened(id: number, extHostTerminalId: string | undefined, name: string, shellLaunchConfig: Json): void;
  $acceptTerminalProcessId(id: number, processId: number): void;
  $acceptTerminalClosed(id: number, exitCode: number | undefined, exitReason: number): void;
  $acceptActiveTerminalChanged(id: number | null): void;
  $acceptTerminalTitleChange(id: number, name: string): void;
};

type Terminal = {id: number; name: string; pid?: number; cwd?: unknown; extHostTerminalId?: string; hideFromUser?: boolean};

export type TerminalHostEvent =
  | {kind: 'replay'; terminals: Terminal[]; active: number | null}
  | {kind: 'opened'; terminal: Terminal}
  | {kind: 'closed'; id: number; exitCode?: number; reason: number}
  | {kind: 'active'; id: number | null}
  | {kind: 'rename'; id: number; name: string};

/** The extension host's UUID until it got `$acceptTerminalOpened`, the app's number after. */
type Id = string | number;

const TIMEOUT_MS = 10_000;
/** The first spawn may wait for the runtime to be unpacked. */
const CREATE_TIMEOUT_MS = 60_000;
const EXIT_PROCESS = 2;

export function createTerminals(ask: Ask, proxy: () => ExtHostTerminals, log: (text: string) => void) {
  const creations = new Map<string, Promise<number | undefined>>();
  /** Ids the extension host knows. */
  const opened = new Set<number>();
  /** Closes that arrived before their open was sent. */
  const held = new Map<number, {exitCode?: number; reason: number}>();
  let active: number | null = null;
  /** Ids for terminals the app never made; its own are positive. */
  let lostId = 0;
  let loggedPty = false;

  const close = (id: number, exitCode: number | undefined, reason: number) => {
    if (opened.delete(id)) {
      proxy().$acceptTerminalClosed(id, exitCode, reason);
    } else {
      held.set(id, {exitCode, reason});
    }
  };

  const announce = (t: Terminal, dto: Json) => {
    proxy().$acceptTerminalOpened(t.id, t.extHostTerminalId, t.name, dto);
    opened.add(t.id);
    if (t.pid !== undefined) {
      proxy().$acceptTerminalProcessId(t.id, t.pid);
    }
    if (active === t.id) {
      proxy().$acceptActiveTerminalChanged(t.id);
    }
    const early = held.get(t.id);
    if (early) {
      held.delete(t.id);
      close(t.id, early.exitCode, early.reason);
    }
  };

  async function create(extHostTerminalId: string, config: Json): Promise<number | undefined> {
    const {name, shellPath, shellArgs, cwd, env, hideFromUser} = config;
    let answer: {id: number; name: string; pid?: number; error?: string};
    if (config.isExtensionCustomPtyTerminal) {
      if (!loggedPty) {
        loggedPty = true;
        log('terminal: pseudoterminals (createTerminal with pty) are not supported');
      }
      answer = {id: --lostId, name: String(name ?? ''), error: 'unsupported'};
    } else {
      try {
        answer = (await ask(
          'terminalCreate',
          {extHostTerminalId, name, shellPath, shellArgs, cwd, env, hideFromUser},
          CREATE_TIMEOUT_MS,
        )) as typeof answer;
      } catch (err) {
        answer = {id: --lostId, name: String(name ?? 'bash'), error: err instanceof Error ? err.message : String(err)};
      }
      if (answer.error) {
        log(`terminal failed to start: ${answer.error}`);
      }
    }
    announce(
      {id: answer.id, name: answer.name, pid: answer.pid, extHostTerminalId},
      {name, executable: shellPath, args: shellArgs, cwd, env, hideFromUser},
    );
    if (answer.error) {
      close(answer.id, undefined, EXIT_PROCESS);
      return undefined;
    }
    return answer.id;
  }

  /** Runs after the creation, so calls made right after createTerminal keep their order. */
  async function call(name: string, id: Id, args: Json = {}): Promise<void> {
    const terminal = typeof id === 'number' ? id : await creations.get(id);
    if (terminal === undefined) {
      return;
    }
    try {
      await ask(name, {id: terminal, ...args}, TIMEOUT_MS);
    } catch (err) {
      log(`${name} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const handlers: Record<string, (...args: any[]) => unknown> = {
    'MainThreadTerminalService.$createTerminal': async (extHostTerminalId: string, config: Json) => {
      const creation = create(extHostTerminalId, config);
      creations.set(extHostTerminalId, creation);
      await creation;
    },
    'MainThreadTerminalService.$sendText': (id: Id, text: string, shouldExecute: boolean) => {
      let data = text.replace(/\r?\n/g, '\r');
      if (shouldExecute && !data.endsWith('\r')) {
        data += '\r';
      }
      return call('terminalWrite', id, {data});
    },
    'MainThreadTerminalService.$show': (id: Id) => call('terminalShow', id),
    'MainThreadTerminalService.$hide': (id: Id) => call('terminalHide', id),
    'MainThreadTerminalService.$dispose': (id: Id) => call('terminalDispose', id),
    'MainThreadTerminalService.$sendProcessProperty': (id: number, property: {type?: string; value?: unknown}) =>
      property.type === 'title' ? call('terminalRename', id, {name: property.value}) : undefined,
  };

  function onEvent(event: TerminalHostEvent): void {
    if (event.kind === 'replay') {
      active = event.active;
      for (const t of event.terminals) {
        announce(t, {name: t.name, cwd: t.cwd, hideFromUser: t.hideFromUser});
      }
    } else if (event.kind === 'opened') {
      const t = event.terminal;
      announce(t, {name: t.name, cwd: t.cwd, hideFromUser: t.hideFromUser});
    } else if (event.kind === 'closed') {
      close(event.id, event.exitCode, event.reason);
    } else if (event.kind === 'active') {
      active = event.id;
      if (active === null || opened.has(active)) {
        proxy().$acceptActiveTerminalChanged(active);
      }
    } else if (event.kind === 'rename' && opened.has(event.id)) {
      proxy().$acceptTerminalTitleChange(event.id, event.name);
    }
  }

  return {handlers, onEvent};
}
