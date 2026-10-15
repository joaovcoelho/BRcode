/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {getPublishedIdentity} from '../core/workspace';
import {listTasks, runTask} from './tasks';
import {spawn, write, type TerminalSessionDTO} from './pty';

export const RUN_UNSUPPORTED = 'Run supports .js, .mjs, .cjs, .ts, .mts, .cts, .py and .sh files';

let lastError: string | undefined;

export function lastRunError(): string | undefined {
  return lastError;
}

/** `rel` is workspace-relative; Node 24 strips TypeScript types natively; python3 is CPython for Android. */
export function cmdlineForFile(rel: string): string | undefined {
  const lower = rel.toLowerCase();
  const arg = shellQuote(rel);
  if (lower.endsWith('.sh')) {
    return `/system/bin/sh ${arg}`;
  }
  if (/\.(m|c)?(js|ts)$/.test(lower)) {
    return `node ${arg}`;
  }
  if (lower.endsWith('.py')) {
    return `python3 ${arg}`;
  }
  return undefined;
}

export function runKeepsSidebarOpen(): boolean {
  return false;
}

export async function runActive(uri?: string): Promise<TerminalSessionDTO | undefined> {
  lastError = undefined;
  const identity = getPublishedIdentity();
  if (!identity) {
    lastError = 'no workspace';
    return undefined;
  }
  // Lazy: './workspace' and './mirror' load native specs that boot-time importers must not need.
  const {relativeToWorkspace} = require('./workspace') as typeof import('./workspace');
  const rel = uri ? relativeToWorkspace(identity, uri) : null;
  const line = rel ? cmdlineForFile(rel) : undefined;
  if (rel && line) {
    try {
      // Run what SAF holds: pulls an external edit of this one file into POSIX (cheap, one path).
      const {syncFile} = require('./mirror') as typeof import('./mirror');
      await syncFile(rel).catch(() => {});
      // The panel's attachTerm kills the session this one replaces (a single terminal binding).
      const session = await spawn({cwd: identity.posixRoot});
      await write(session.id, `${line}\n`);
      return {...session, title: 'Run'};
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'run failed';
      return undefined;
    }
  }
  const tasks = await listTasks();
  if (tasks.length === 1) {
    return runTask(tasks[0].id);
  }
  lastError = tasks.length ? 'pick a task' : RUN_UNSUPPORTED;
  return undefined;
}

export function registerRun(): void {
  lastError = undefined;
  bindCommand('workbench.action.debug.run', () => runActive());
}

function shellQuote(text: string): string {
  return /^[\w./-]+$/.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`;
}
