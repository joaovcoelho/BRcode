/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {getExtHostStatus, invokeMainThread} from './extHost';

export type DebugLaunchDTO = {
  type: string;
  request: 'launch' | 'attach';
  program?: string;
  cwd: string;
};

export type DebugStoppedDTO = {
  threadId: number;
  reason: string;
  line: number;
  column: number;
  uri: string;
};

const byUri = new Map<string, Set<number>>();
const listeners = new Set<() => void>();
let stopped: DebugStoppedDTO | undefined;

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeDebug(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function toggleBreakpoint(uri: string, line: number): number[] {
  if (!uri || !Number.isInteger(line) || line < 1) {
    return getBreakpoints(uri);
  }
  const set = byUri.get(uri) ?? new Set<number>();
  if (set.has(line)) {
    set.delete(line);
  } else {
    set.add(line);
  }
  if (set.size === 0) {
    byUri.delete(uri);
  } else {
    byUri.set(uri, set);
  }
  notify();
  return getBreakpoints(uri);
}

export function getBreakpoints(uri: string): number[] {
  return [...(byUri.get(uri) ?? [])].sort((a, b) => a - b);
}

export function getStopped(): DebugStoppedDTO | undefined {
  return stopped;
}

export async function launch(dto: DebugLaunchDTO): Promise<DebugStoppedDTO | undefined> {
  stopped = undefined;
  const identity = getPublishedIdentity();
  if (!identity) {
    notify();
    return undefined;
  }
  if (!dto.program || !underPosix(dto.cwd, identity.posixRoot) || !underPosix(dto.program, identity.posixRoot)) {
    notify();
    return undefined;
  }
  if (getExtHostStatus().state !== 'ready') {
    notify();
    return undefined;
  }
  const line = getBreakpoints(dto.program)[0];
  try {
    // ponytail: fixture debugLaunch RPC until a real DAP adapter process exists
    const raw = await invokeMainThread('debugLaunch', line ? {...dto, line} : dto);
    const next = mapStopped(raw);
    stopped = next;
    notify();
    return next;
  } catch {
    notify();
    return undefined;
  }
}

export function continueDebug(): void {
  stopped = undefined;
  notify();
}

export function stopDebug(): void {
  stopped = undefined;
  notify();
}

export function registerDebug(): void {
  byUri.clear();
  stopped = undefined;
  bindCommand('workbench.action.debug.start', async () => {
    const identity = getPublishedIdentity();
    if (!identity) {
      return undefined;
    }
    return launch({
      type: 'fixture',
      request: 'launch',
      cwd: identity.posixRoot,
    });
  });
  bindCommand('workbench.action.debug.continue', async () => {
    continueDebug();
  });
  bindCommand('workbench.action.debug.stop', async () => {
    stopDebug();
  });
}

function mapStopped(raw: unknown): DebugStoppedDTO | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const row = raw as {
    threadId?: unknown;
    reason?: unknown;
    line?: unknown;
    column?: unknown;
    uri?: unknown;
  };
  if (
    typeof row.threadId !== 'number' ||
    typeof row.reason !== 'string' ||
    typeof row.line !== 'number' ||
    typeof row.column !== 'number' ||
    typeof row.uri !== 'string'
  ) {
    return undefined;
  }
  return {
    threadId: row.threadId,
    reason: row.reason,
    line: row.line,
    column: row.column,
    uri: row.uri,
  };
}

function underPosix(uri: string, root: string): boolean {
  const abs = stripSlash(toAbs(uri));
  const base = stripSlash(toAbs(root));
  return abs === base || abs.startsWith(`${base}/`);
}

function stripSlash(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.length === 0 ? '/' : trimmed;
}
