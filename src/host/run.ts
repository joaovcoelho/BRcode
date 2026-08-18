/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {listTasks, runTask} from './tasks';
import {spawn, write, type TerminalSessionDTO} from './pty';

let lastError: string | undefined;

export function lastRunError(): string | undefined {
  return lastError;
}

export function cmdlineForFile(name: string): string | undefined {
  const lower = name.toLowerCase();
  if (lower.endsWith('.sh') || lower.endsWith('.bash')) {
    return `/system/bin/sh ${name}`;
  }
  if (/\.(mjs|cjs|js)$/.test(lower)) {
    return `node ${name}`;
  }
  if (lower.endsWith('.py')) {
    return `python3 ${name} || python ${name}`;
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
  const name = uri?.split('/').pop() ?? '';
  const rel = uri ? relUnderRoot(uri, identity.posixRoot, name) : '';
  const line = rel ? cmdlineForFile(rel) : undefined;
  if (line) {
    try {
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
  lastError = tasks.length ? 'pick a task' : 'nothing to run';
  return undefined;
}

export function registerRun(): void {
  lastError = undefined;
  bindCommand('workbench.action.debug.run', () => runActive());
}

function relUnderRoot(uri: string, posixRoot: string, fallback: string): string {
  const abs = toAbs(uri);
  const root = toAbs(posixRoot);
  if (abs === root) {
    return fallback;
  }
  if (abs.startsWith(`${root}/`)) {
    return abs.slice(root.length + 1);
  }
  return fallback;
}
