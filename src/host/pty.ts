/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import NativeBRCoreApp from '../../specs/NativeBRCoreApp';
import NativeBRCorePty from '../../specs/NativeBRCorePty';
import {FileError, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {getExtHostStatus, invokeMainThread} from './extHost';

export type PtySpawnDTO = {
  cwd: string;
  cols: number;
  rows: number;
  env: {[k: string]: string};
  shell: string;
};

export type PtyEvent =
  | {type: 'data'; bytes: string}
  | {type: 'exit'; code: number}
  | {type: 'error'; message: string};

export type TerminalSessionDTO = {
  id: string;
  title: string;
  cwd: string;
};

/** Exit codes reported by native waitFor, consumed by read() once output is drained. */
const exits = new Map<string, number>();

/** KTD5 shell env: bundled bin first, app-private HOME/TMPDIR, mkshrc (mksh) and bashrc (bash, via BRCODE_RC) carry the OSC 633;D prompt. */
export function shellEnv(): {[k: string]: string} {
  const dirs = NativeBRCoreApp.appDirs();
  const files = dirs.appRoot;
  return {
    // home/.local/bin: npm -g and pip --user programs. alpine: programs apk installs (full flavor).
    PATH: `${files}/bin:${files}/home/.local/bin:${files}/alpine/usr/bin:${files}/alpine/usr/sbin:${files}/alpine/bin:${files}/alpine/sbin:/system/bin`,
    HOME: `${files}/home`,
    TMPDIR: dirs.tmpDir,
    LD_LIBRARY_PATH: dirs.nativeLibDir,
    ENV: `${files}/etc/mkshrc`,
    BRCODE_RC: `${files}/etc/bashrc`,
    TERM: 'xterm-256color',
    // Written by ExecSupport.kt prepareExecDirs.
    PYTHONHOME: `${files}/python`,
    SSL_CERT_FILE: `${files}/etc/cacert.pem`,
  };
}

/** Extension environmentVariableCollection changes; any failure keeps the base env (values may be secrets, never logged). */
async function extensionEnv(base: {[k: string]: string}): Promise<{[k: string]: string}> {
  try {
    if (getExtHostStatus().state !== 'ready') {
      return base;
    }
    const merged = await invokeMainThread('terminalEnv', base);
    if (merged && typeof merged === 'object') {
      return merged as {[k: string]: string};
    }
    console.warn('terminalEnv: no result, using base env');
  } catch (err) {
    console.warn(`terminalEnv failed: ${err instanceof Error ? err.name : 'error'}`);
  }
  return base;
}

export async function spawn(dto: Partial<PtySpawnDTO> = {}): Promise<TerminalSessionDTO> {
  const identity = getPublishedIdentity();
  if (!identity) {
    throw new FileError('PERM', 'no workspace');
  }
  const cwd = dto.cwd ?? identity.posixRoot;
  if (!underPosixRoot(cwd, identity.posixRoot)) {
    throw new FileError('FOREIGN', 'outside posixRoot', cwd);
  }
  const cols = dto.cols ?? 80;
  const rows = dto.rows ?? 24;
  const env = await extensionEnv({...shellEnv(), ...dto.env});
  const shell = dto.shell ?? `${NativeBRCoreApp.appDirs().appRoot}/bin/bash`;
  const id = await NativeBRCorePty.spawn(cwd, cols, rows, env, shell);
  NativeBRCorePty.waitFor(id).then(
    code => exits.set(id, code),
    () => {},
  );
  return {id, title: shellName(shell), cwd};
}

export async function write(sessionId: string, bytes: string): Promise<void> {
  await NativeBRCorePty.write(sessionId, bytes);
}

/** C-PTY data pump until Terminal/01. */
export async function read(sessionId: string): Promise<PtyEvent> {
  const bytes = await NativeBRCorePty.read(sessionId);
  const code = exits.get(sessionId);
  if (!bytes && code !== undefined) {
    exits.delete(sessionId);
    // Frees the native session; the process is already reaped, so nothing is signalled.
    NativeBRCorePty.kill(sessionId).catch(() => {});
    return {type: 'exit', code};
  }
  return {type: 'data', bytes};
}

export async function resize(sessionId: string, cols: number, rows: number): Promise<void> {
  await NativeBRCorePty.resize(sessionId, cols, rows);
}

export async function kill(sessionId: string): Promise<PtyEvent> {
  await NativeBRCorePty.kill(sessionId);
  return {type: 'exit', code: 0};
}

function underPosixRoot(cwd: string, root: string): boolean {
  const abs = stripSlash(toAbs(cwd));
  const base = stripSlash(toAbs(root));
  return abs === base || abs.startsWith(`${base}/`);
}

function stripSlash(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.length === 0 ? '/' : trimmed;
}

function shellName(shell: string): string {
  return shell.split('/').filter(Boolean).pop() ?? 'sh';
}
