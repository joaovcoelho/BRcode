/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';

export type ScmChangeDTO = {
  uri: string;
  status: 'M' | 'A' | 'D' | 'U' | '?' | 'C' | 'R';
};

export type ScmStateDTO = {
  branch: string | null;
  ahead: number;
  behind: number;
  changes: ScmChangeDTO[];
  error?: string;
};

const listeners = new Set<() => void>();
let last: ScmStateDTO = emptyState();

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeScm(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getScmState(): ScmStateDTO {
  return last;
}

export async function refreshScm(): Promise<ScmStateDTO> {
  last = await loadState();
  notify();
  return last;
}

export async function initScm(): Promise<ScmStateDTO> {
  const identity = getPublishedIdentity();
  if (!identity) {
    last = emptyState('no workspace');
    notify();
    return last;
  }
  const git = await findGit();
  if (!git) {
    last = emptyState('git missing');
    notify();
    return last;
  }
  // ponytail: Host execFile of real git until vscode git extension RPC; cwd is posixRoot.
  const cwd = toAbs(identity.posixRoot);
  const result = await loadProc().execFile(git, ['init'], cwd);
  if (result.exitCode !== 0) {
    last = emptyState(result.stderr.trim() || 'git init failed');
    notify();
    return last;
  }
  return refreshScm();
}

export function registerScm(): void {
  last = emptyState();
  bindCommand('git.refresh', async () => refreshScm());
  bindCommand('git.init', async () => initScm());
}

function emptyState(error?: string): ScmStateDTO {
  const state: ScmStateDTO = {branch: null, ahead: 0, behind: 0, changes: []};
  if (error) {
    state.error = error;
  }
  return state;
}

async function findGit(): Promise<string | undefined> {
  try {
    const found = await loadProc().which('git');
    return found || undefined;
  } catch {
    return undefined;
  }
}

async function loadState(): Promise<ScmStateDTO> {
  const identity = getPublishedIdentity();
  if (!identity) {
    return emptyState('no workspace');
  }
  const git = await findGit();
  if (!git) {
    return emptyState('git missing');
  }
  const cwd = toAbs(identity.posixRoot);
  const result = await loadProc().execFile(
    git,
    ['status', '--porcelain=v1', '-b'],
    cwd,
  );
  if (result.exitCode !== 0) {
    return emptyState(result.stderr.trim() || 'not a git repository');
  }
  return parsePorcelain(result.stdout, identity.posixRoot);
}

function parsePorcelain(stdout: string, posixRoot: string): ScmStateDTO {
  const state: ScmStateDTO = {branch: null, ahead: 0, behind: 0, changes: []};
  for (const line of stdout.split('\n')) {
    if (!line) {
      continue;
    }
    if (line.startsWith('## ')) {
      applyBranch(state, line.slice(3));
      continue;
    }
    const xy = line.slice(0, 2);
    const rest = line.slice(3);
    const rel = rest.includes(' -> ') ? rest.slice(rest.lastIndexOf(' -> ') + 4) : rest;
    state.changes.push({uri: joinUri(posixRoot, rel), status: mapStatus(xy)});
  }
  return state;
}

function applyBranch(state: ScmStateDTO, head: string): void {
  const ahead = /ahead (\d+)/.exec(head);
  const behind = /behind (\d+)/.exec(head);
  if (ahead) {
    state.ahead = Number(ahead[1]);
  }
  if (behind) {
    state.behind = Number(behind[1]);
  }
  const fresh = /No commits yet on (.+)/.exec(head);
  if (fresh) {
    state.branch = fresh[1].trim();
    return;
  }
  const name = head.split('...')[0].trim();
  state.branch = name === 'HEAD (no branch)' ? null : name;
}

function mapStatus(xy: string): ScmChangeDTO['status'] {
  if (xy === '??') {
    return '?';
  }
  if (xy.includes('U') || xy === 'AA' || xy === 'DD') {
    return 'U';
  }
  if (xy.includes('R')) {
    return 'R';
  }
  if (xy.includes('C')) {
    return 'C';
  }
  if (xy.includes('D')) {
    return 'D';
  }
  if (xy.includes('A')) {
    return 'A';
  }
  if (xy.includes('M')) {
    return 'M';
  }
  return '?';
}

function joinUri(posixRoot: string, rel: string): string {
  const base = toAbs(posixRoot).replace(/\/+$/, '');
  const path = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  return asFileUri(`${base}/${path}`);
}

function loadProc(): {
  which(name: string): Promise<string>;
  execFile(
    file: string,
    args: readonly string[],
    cwd: string,
  ): Promise<{stdout: string; stderr: string; exitCode: number}>;
} {
  return require('../../specs/NativeBRCoreProc').default;
}
