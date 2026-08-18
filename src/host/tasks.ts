/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {FileError, asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {getExtHostStatus, invokeMainThread} from './extHost';
import {read} from './files';
import type {TerminalSessionDTO} from './pty';

export type TaskDTO = {
  id: string;
  label: string;
  type: string;
  source: string;
};

type StoredTask = TaskDTO & {cmdline: string};

let stored: StoredTask[] = [];
let lastError: string | undefined;

export function lastTaskError(): string | undefined {
  return lastError;
}

export async function listTasks(): Promise<TaskDTO[]> {
  stored = [];
  lastError = undefined;
  const identity = getPublishedIdentity();
  if (!identity) {
    lastError = 'no workspace';
    return [];
  }
  stored.push(...(await readWorkspaceTasks(identity.posixRoot)));
  stored.push(...(await readContributedTasks()));
  return stored.map(asDto);
}

export async function runTask(id: string): Promise<TerminalSessionDTO | undefined> {
  if (stored.length === 0) {
    await listTasks();
  }
  const task = stored.find(row => row.id === id);
  if (!task || lastError) {
    return undefined;
  }
  if (!task.cmdline) {
    lastError = 'task has no command';
    return undefined;
  }
  const identity = getPublishedIdentity();
  if (!identity) {
    lastError = 'no workspace';
    return undefined;
  }
  const pty = loadPty();
  const session = await pty.spawn({cwd: identity.posixRoot});
  await pty.write(session.id, `${task.cmdline}\n`);
  return {...session, title: task.label};
}

export function registerTasks(): void {
  stored = [];
  lastError = undefined;
  bindCommand('workbench.action.tasks.runTask', async args => {
    const id = typeof args[0] === 'string' ? args[0] : undefined;
    if (id) {
      return runTask(id);
    }
    const tasks = await listTasks();
    if (lastError) {
      return lastError;
    }
    if (tasks.length === 1) {
      return runTask(tasks[0].id);
    }
    return tasks;
  });
}

async function readWorkspaceTasks(posixRoot: string): Promise<StoredTask[]> {
  const uri = `${asFileUri(toAbs(posixRoot)).replace(/\/$/, '')}/.vscode/tasks.json`;
  let text: string;
  try {
    text = (await read(uri)).text;
  } catch (err) {
    if (err instanceof FileError && err.code === 'NOT_FOUND') {
      return [];
    }
    lastError = err instanceof Error ? err.message : String(err);
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isObj(parsed) || !Array.isArray(parsed.tasks)) {
      lastError = 'malformed tasks.json';
      return [];
    }
    const out: StoredTask[] = [];
    for (const raw of parsed.tasks) {
      const task = mapWorkspaceTask(raw);
      if (task) {
        out.push(task);
      }
    }
    return out;
  } catch {
    lastError = 'malformed tasks.json';
    return [];
  }
}

async function readContributedTasks(): Promise<StoredTask[]> {
  try {
    if (getExtHostStatus().state !== 'ready') {
      return [];
    }
    const raw = await invokeMainThread('listContributedTasks');
    if (!Array.isArray(raw)) {
      return [];
    }
    const out: StoredTask[] = [];
    for (const row of raw) {
      const task = mapContributed(row);
      if (task) {
        out.push(task);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function mapWorkspaceTask(raw: unknown): StoredTask | undefined {
  if (!isObj(raw) || typeof raw.label !== 'string' || !raw.label) {
    return undefined;
  }
  const type = typeof raw.type === 'string' ? raw.type : 'shell';
  const cmdline = commandLine(raw);
  return {
    id: `workspace:${raw.label}`,
    label: raw.label,
    type,
    source: 'workspace',
    cmdline,
  };
}

function mapContributed(raw: unknown): StoredTask | undefined {
  if (!isObj(raw) || typeof raw.label !== 'string' || !raw.label) {
    return undefined;
  }
  const type = typeof raw.type === 'string' ? raw.type : 'shell';
  const source = typeof raw.source === 'string' ? raw.source : 'extension';
  return {
    id: typeof raw.id === 'string' ? raw.id : `extension:${raw.label}`,
    label: raw.label,
    type,
    source,
    cmdline: commandLine(raw),
  };
}

function commandLine(raw: {[key: string]: unknown}): string {
  if (typeof raw.command === 'string') {
    const args = Array.isArray(raw.args)
      ? raw.args.filter((a): a is string | number => typeof a === 'string' || typeof a === 'number')
      : [];
    return [raw.command, ...args.map(String)].join(' ').trim();
  }
  return '';
}

function asDto(row: StoredTask): TaskDTO {
  return {id: row.id, label: row.label, type: row.type, source: row.source};
}

function isObj(v: unknown): v is {[key: string]: unknown} {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function loadPty(): {
  spawn(dto?: {cwd?: string}): Promise<TerminalSessionDTO>;
  write(id: string, bytes: string): Promise<void>;
} {
  return require('./pty');
}
