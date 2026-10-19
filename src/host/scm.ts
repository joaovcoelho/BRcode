/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {read} from './files';
import {syncPosix} from './mirror';

export type ScmChangeDTO = {
  uri: string;
  status: 'M' | 'A' | 'D' | 'U' | '?' | 'C' | 'R';
  /** In the index (Staged Changes) rather than the working tree. A file can be listed in both. */
  staged: boolean;
  /** Repo-relative path git reported; the uri is for display and reads, never for git arguments. */
  path?: string;
  /** Rename source: unstaging a rename must reset both paths. */
  origPath?: string;
};

export type ScmErrorCode = 'NO_REPO' | 'NEEDS_IDENTITY' | 'UNBORN_HEAD' | 'GIT';

export type ScmStateDTO = {
  branch: string | null;
  ahead: number;
  behind: number;
  changes: ScmChangeDTO[];
  error?: string;
  code?: ScmErrorCode;
};

export type ScmLogEntryDTO = {hash: string; subject: string};

/** HEAD vs working tree. `original` is empty for an untracked file or an unborn HEAD. */
export type ScmDiffDTO = {uri: string; original: string; modified: string};

export class ScmError extends Error {
  constructor(
    readonly code: ScmErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ScmError';
  }
}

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
  if (!getPublishedIdentity()) {
    last = emptyState('no workspace');
    notify();
    return last;
  }
  try {
    return await mutate(['init', '-b', 'main']);
  } catch (err) {
    last = errorState(err);
    notify();
    return last;
  }
}

export function stage(changes: ScmChangeDTO[]): Promise<ScmStateDTO> {
  return mutate(['add', '-A', '--', ...changes.map(relOf)]);
}

export function unstage(changes: ScmChangeDTO[]): Promise<ScmStateDTO> {
  // `reset -- <path>` also works on an unborn HEAD, where `restore --staged` does not.
  const paths = changes.flatMap(c => (c.origPath ? [relOf(c), c.origPath] : [relOf(c)]));
  return mutate(['reset', '-q', '--', ...paths]);
}

/** Reverts working-tree changes; untracked files are deleted. No git runs unless `confirm` resolves true. */
export async function discard(
  changes: ScmChangeDTO[],
  confirm: (names: string[]) => Promise<boolean>,
): Promise<ScmStateDTO> {
  if (!(await confirm(changes.map(c => relOf(c))))) {
    return last;
  }
  const untracked = changes.filter(c => c.status === '?').map(relOf);
  const tracked = changes.filter(c => c.status !== '?').map(relOf);
  try {
    if (untracked.length) {
      await git(['clean', '-fdq', '--', ...untracked]);
    }
    if (tracked.length) {
      await git(['restore', '--', ...tracked]);
    }
  } finally {
    // Even after a partial failure the files git already changed must reach SAF and the view.
    await afterMutation();
  }
  return last;
}

export async function commit(message: string): Promise<ScmStateDTO> {
  if (!message.trim()) {
    throw new Error('Commit message is empty');
  }
  const ident = await git(['config', '--get-regexp', '^user\\.(name|email)$']).catch(() => '');
  if (!/^user\.name \S/m.test(ident) || !/^user\.email \S/m.test(ident)) {
    throw new ScmError('NEEDS_IDENTITY', 'Set your name and email to commit');
  }
  return mutate(['commit', '-q', '-m', message]);
}

/** Global identity: HOME is filesDir/home on device, so every repo in the app shares it. */
export async function setIdentity(name: string, email: string): Promise<void> {
  if (!name.trim() || !email.trim()) {
    throw new Error('Name and email are required');
  }
  await git(['config', '--global', 'user.name', name.trim()]);
  await git(['config', '--global', 'user.email', email.trim()]);
}

export async function log(n = 20): Promise<ScmLogEntryDTO[]> {
  let out: string;
  try {
    out = await git(['log', `-n${n}`, '--format=%h%x09%s']);
  } catch (err) {
    if (err instanceof ScmError && err.code === 'UNBORN_HEAD') {
      return [];
    }
    throw err;
  }
  return out
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const tab = line.indexOf('\t');
      return {hash: line.slice(0, tab), subject: line.slice(tab + 1)};
    });
}

// ponytail: HEAD vs working tree for both groups; VS Code diffs the index for staged changes.
export async function diff(change: ScmChangeDTO): Promise<ScmDiffDTO> {
  const original =
    change.status === '?'
      ? ''
      : await git(['show', `HEAD:./${relOf(change)}`]).catch(err => {
          // New in the index, or no commit yet: the original is empty. Anything else is real.
          if (err instanceof ScmError && (err.code === 'UNBORN_HEAD' || /does not exist|exists on disk, but not in/.test(err.message))) {
            return '';
          }
          throw err;
        });
  const modified = change.status === 'D' ? '' : (await read(change.uri)).text;
  return {uri: change.uri, original, modified};
}

export function registerScm(): void {
  last = emptyState();
  vetted.clear();
  bindCommand('git.refresh', async () => refreshScm());
  bindCommand('git.init', async () => initScm());
}

async function mutate(args: string[]): Promise<ScmStateDTO> {
  await git(args);
  return afterMutation();
}

// .git and working-tree changes must reach the user's SAF folder (no-op for posix-direct).
async function afterMutation(): Promise<ScmStateDTO> {
  await syncPosix().catch(() => {});
  return refreshScm();
}

function emptyState(error?: string, code?: ScmErrorCode): ScmStateDTO {
  const state: ScmStateDTO = {branch: null, ahead: 0, behind: 0, changes: []};
  if (error) {
    state.error = error;
  }
  if (code) {
    state.code = code;
  }
  return state;
}

function errorState(err: unknown): ScmStateDTO {
  return err instanceof ScmError
    ? emptyState(err.message, err.code)
    : emptyState(err instanceof Error ? err.message : String(err), 'GIT');
}

function codeOf(stderr: string): ScmErrorCode {
  if (/not a git repository/i.test(stderr)) {
    return 'NO_REPO';
  }
  if (/tell me who you are|unable to auto-detect email|empty ident/i.test(stderr)) {
    return 'NEEDS_IDENTITY';
  }
  if (/does not have any commits yet|invalid object name 'HEAD'|ambiguous argument 'HEAD'/i.test(stderr)) {
    return 'UNBORN_HEAD';
  }
  return 'GIT';
}

async function findGit(): Promise<string | undefined> {
  try {
    const found = await loadProc().which('git');
    return found || undefined;
  } catch {
    return undefined;
  }
}

// ponytail: Host execFile of real git until vscode git extension RPC; cwd is posixRoot, so only a
// repo at the workspace root (or above it) is seen; one in a subfolder is not discovered.
// One git process at a time: a stale status must not overwrite a newer one, and two writers
// would fight over .git/index.lock.
let queue: Promise<unknown> = Promise.resolve();

function git(args: string[]): Promise<string> {
  const run = queue.then(() => runGit(args));
  queue = run.catch(() => {});
  return run;
}

// Command-line -c outranks repo config: a hostile .git/config cannot start fsmonitor or hooks.
const SAFE = ['-c', 'core.quotePath=false', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null'];
// Local config keys that make git run a program; a repo carrying any of them is refused.
const RUNS_COMMANDS =
  /^(filter\.|include\.|includeif\.|hook\.|alias\.|diff\..+\.(command|textconv)$|merge\..+\.driver$|core\.(fsmonitor|hookspath|sshcommand|gitproxy|askpass|pager|editor)$)/i;
const vetted = new Map<string, Promise<void>>();

async function runGit(args: string[]): Promise<string> {
  const identity = getPublishedIdentity();
  if (!identity) {
    throw new ScmError('NO_REPO', 'no workspace');
  }
  const bin = await findGit();
  if (!bin) {
    throw new ScmError('GIT', 'git missing');
  }
  const cwd = toAbs(identity.posixRoot);
  // ponytail: vetted once per workspace per app run; a config edited mid-session is the user's own.
  if (!vetted.has(cwd)) {
    vetted.set(cwd, vetConfig(bin, cwd));
  }
  try {
    await vetted.get(cwd);
  } catch (err) {
    vetted.delete(cwd);
    throw err;
  }
  let result;
  try {
    result = await loadProc().execFile(bin, [...SAFE, ...args], cwd, 0);
  } catch (err) {
    // ponytail: git runs with execFile's default 8 s limit; a killed writer can leave .git/index.lock behind.
    const msg = err instanceof Error ? err.message : String(err);
    throw new ScmError('GIT', /timed out/i.test(msg) ? `git ${args[0]} timed out (large repo?)` : msg);
  }
  if (result.exitCode !== 0) {
    // `commit` with nothing staged explains itself on stdout.
    const message = result.stderr.trim() || result.stdout.trim() || `git ${args[0]} failed`;
    throw new ScmError(codeOf(message), message);
  }
  return result.stdout;
}

/** Refuses repos whose own config would make git run programs (the folder may come from anyone). */
async function vetConfig(bin: string, cwd: string): Promise<void> {
  const res = await loadProc().execFile(bin, ['config', '--local', '--list', '--name-only', '--no-includes'], cwd, 0);
  if (res.exitCode !== 0) {
    return; // no repository yet
  }
  const bad = res.stdout.split('\n').filter(k => RUNS_COMMANDS.test(k.trim()));
  if (bad.length) {
    throw new ScmError('GIT', `Repository config runs commands (${bad.join(', ')}); BRcode will not run git here`);
  }
}

async function loadState(): Promise<ScmStateDTO> {
  const identity = getPublishedIdentity();
  if (!identity) {
    return emptyState('no workspace');
  }
  try {
    return parseStatus(await git(['status', '--porcelain=v2', '--branch']), identity.posixRoot);
  } catch (err) {
    return errorState(err);
  }
}

// ponytail: no -z (NUL may not survive the TurboModule string bridge); paths git C-quotes
// (quotes, backslashes, control characters) keep their quoting.
export function parseStatus(stdout: string, posixRoot: string): ScmStateDTO {
  const state: ScmStateDTO = {branch: null, ahead: 0, behind: 0, changes: []};
  for (const line of stdout.split('\n')) {
    const f = line.split(' ');
    if (f[0] === '#') {
      if (f[1] === 'branch.head') {
        state.branch = f[2] === '(detached)' ? null : f[2];
      } else if (f[1] === 'branch.ab') {
        state.ahead = Number(f[2].slice(1));
        state.behind = Number(f[3].slice(1));
      }
      continue;
    }
    // Ordinary (1), renamed (2) and unmerged (u) entries: path after 8, 9 and 10 fields.
    const skip = {'1': 8, '2': 9, u: 10, '?': 1}[f[0]];
    if (!skip) {
      continue;
    }
    const [path, origPath] = f.slice(skip).join(' ').split('\t');
    const uri = joinUri(posixRoot, path);
    const xy = f[0] === '?' ? '??' : f[1];
    if (f[0] === 'u' || xy === '??') {
      state.changes.push({uri, path, status: f[0] === 'u' ? 'U' : '?', staged: false});
      continue;
    }
    if (xy[0] !== '.') {
      state.changes.push({uri, path, ...(origPath ? {origPath} : {}), status: mapStatus(xy[0]), staged: true});
    }
    if (xy[1] !== '.') {
      state.changes.push({uri, path, status: mapStatus(xy[1]), staged: false});
    }
  }
  return state;
}

function mapStatus(c: string): ScmChangeDTO['status'] {
  return c === 'A' || c === 'D' || c === 'R' || c === 'C' ? c : 'M';
}

function relOf(change: ScmChangeDTO): string {
  if (change.path) {
    return change.path;
  }
  const base = toAbs(getPublishedIdentity()?.posixRoot ?? '').replace(/\/+$/, '');
  const abs = toAbs(change.uri);
  return abs.startsWith(`${base}/`) ? abs.slice(base.length + 1) : abs;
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
    timeoutMs: number,
  ): Promise<{stdout: string; stderr: string; exitCode: number}>;
} {
  return require('../../specs/NativeBRCoreProc').default;
}
