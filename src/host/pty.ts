/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {DeviceEventEmitter} from 'react-native';
import NativeBRCoreApp from '../../specs/NativeBRCoreApp';
import NativeBRCorePty from '../../specs/NativeBRCorePty';
import {FileError, posixRootPath, toAbs} from '../core/files';
import {getPublishedIdentity, WorkspaceIdentity} from '../core/workspace';
import {getConfiguration} from './configuration';
import {getExtHostStatus, invokeMainThread} from './extHost';

export type PtySpawnDTO = {
  cwd: string;
  cols: number;
  rows: number;
  env: {[k: string]: string};
  shell: string;
  args: string[];
  unsetEnv: string[];
  /** Fail the spawn on a missing shell instead of falling back to the system sh. */
  strictShell: boolean;
  /** Allows a cwd outside the workspace; native resolveCwd still confines it to the app files dir. */
  anyCwdUnderFiles: boolean;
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

// bash's bundled termcap finds no /etc/termcap on Android; without an entry readline treats the
// terminal as dumb and redraws long input lines by scrolling them sideways (`infocmp -Cr xterm-256color`).
const XTERM_TERMCAP =
  "xterm-256color|xterm with 256 colors:am:bs:km:mi:ms:xn:co#80:it#8:li#24:AL=\\E[%dL:DC=\\E[%dP:DL=\\E[%dM:DO=\\E[%dB:IC=\\E[%d@:K2=\\EOE:LE=\\E[%dD:RI=\\E[%dC:SF=\\E[%dS:SR=\\E[%dT:UP=\\E[%dA:ae=\\E(B:al=\\E[L:as=\\E(0:bl=^G:bt=\\E[Z:cd=\\E[J:ce=\\E[K:cl=\\E[H\\E[2J:cm=\\E[%i%d;%dH:cr=^M:cs=\\E[%i%d;%dr:ct=\\E[3g:dc=\\E[P:dl=\\E[M:do=^J:ec=\\E[%dX:ei=\\E[4l:ho=\\E[H:im=\\E[4h:is=\\E[!p\\E[?3;4l\\E[4l\\E>:k1=\\EOP:k2=\\EOQ:k3=\\EOR:k4=\\EOS:k5=\\E[15~:k6=\\E[17~:k7=\\E[18~:k8=\\E[19~:k9=\\E[20~:kD=\\E[3~:kI=\\E[2~:kN=\\E[6~:kP=\\E[5~:kb=^H:kd=\\EOB:ke=\\E[?1l\\E>:kh=\\EOH:kl=\\EOD:kr=\\EOC:ks=\\E[?1h\\E=:ku=\\EOA:le=^H:mb=\\E[5m:md=\\E[1m:me=\\E[0m:mh=\\E[2m:mm=\\E[?1034h:mo=\\E[?1034l:mr=\\E[7m:nd=\\E[C:rc=\\E8:sc=\\E7:se=\\E[27m:sf=^J:so=\\E[7m:sr=\\EM:st=\\EH:ta=^I:te=\\E[?1049l:ti=\\E[?1049h:ue=\\E[24m:up=\\E[A:us=\\E[4m:vb=\\E[?5h\\E[?5l:ve=\\E[?12l\\E[?25h:vi=\\E[?25l:vs=\\E[?12;25h:";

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
    TERMCAP: XTERM_TERMCAP,
    COLORTERM: 'truecolor',
    // Written by ExecSupport.kt prepareExecDirs.
    PYTHONHOME: `${files}/python`,
    SSL_CERT_FILE: `${files}/etc/cacert.pem`,
  };
}

/** bashrc's prompt shows this name, not the workspace's hash directory: setting `brcode.terminal.promptName`, else the folder name. */
function promptEnv(identity: WorkspaceIdentity): {[k: string]: string} {
  let name: unknown;
  try {
    name = getConfiguration('brcode.terminal.promptName');
  } catch {
    // Settings not booted yet: a cosmetic name must not block the shell.
  }
  return {
    BRCODE_WORKSPACE: posixRootPath(identity),
    BRCODE_PROMPT_NAME: (typeof name === 'string' && name.trim()) || identity.folders[0]?.name || 'workspace',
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

export async function spawn(
  dto: Partial<PtySpawnDTO> = {},
): Promise<TerminalSessionDTO & {pid: number}> {
  const identity = getPublishedIdentity();
  if (!identity) {
    throw new FileError('PERM', 'no workspace');
  }
  const cwd = dto.cwd ?? identity.posixRoot;
  if (!dto.anyCwdUnderFiles && !underPosixRoot(cwd, identity.posixRoot)) {
    throw new FileError('FOREIGN', 'outside posixRoot', cwd);
  }
  const cols = dto.cols ?? 80;
  const rows = dto.rows ?? 24;
  const env = await extensionEnv({...shellEnv(), ...promptEnv(identity), ...dto.env});
  const shell = dto.shell ?? `${NativeBRCoreApp.appDirs().appRoot}/bin/bash`;
  // TurboModules check the argument count, so the optional fields are always sent.
  const {id, pid} = await NativeBRCorePty.spawn(
    cwd,
    cols,
    rows,
    env,
    shell,
    dto.args ?? [],
    dto.unsetEnv ?? [],
    dto.strictShell ?? false,
  );
  NativeBRCorePty.waitFor(id).then(
    code => {
      exits.set(id, code);
      // The end event can come before the code: read once more, with no timer.
      DeviceEventEmitter.emit('brcodeOutput', id);
    },
    () => {},
  );
  return {id, title: shellName(shell), cwd, pid};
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
    // The native session stays, so the tab can still replay its output; closing the tab kills it.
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
