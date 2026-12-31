/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// ~/.ssh and the OpenSSH programs. Every program runs with an argument list; the few shell scripts are
// constants that get user data only as positional parameters. The app never sees a passphrase.

import {hostEntry, hostNames, isKeyName, ownBlock, quoted, type ConfigFs, type NewHost} from './config';
import {allowIncluded} from './editorFiles';

export type Sys = {
  appRoot: string;
  exec(file: string, args: string[]): Promise<{stdout: string; stderr: string; exitCode: number}>;
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  /** The system file picker; a copy of the file in `dir`. Rejects with code CANCELLED. */
  pick(dir: string): Promise<string>;
};

export function deviceSys(): Sys {
  // Lazy: these load native specs that boot-time importers must not need.
  const app = require('../../../specs/NativeBRCoreApp') as typeof import('../../../specs/NativeBRCoreApp');
  const fs = (require('../../../specs/NativeBRCoreFS') as typeof import('../../../specs/NativeBRCoreFS')).default;
  const proc = (require('../../../specs/NativeBRCoreProc') as typeof import('../../../specs/NativeBRCoreProc')).default;
  const {appRoot} = app.default.appDirs();
  return {
    appRoot,
    exec: (file, args) => proc.execFile(file, args, `${appRoot}/home`, 0),
    read: path => fs.posixReadText(path),
    write: (path, text) => fs.posixWriteTextAtomic(path, text),
    pick: dir => fs.pickDocument(dir),
  };
}

export const paths = (sys: Sys) => {
  const home = `${sys.appRoot}/home`;
  const dir = `${home}/.ssh`;
  return {home, dir, config: `${dir}/config`, bin: (name: string) => `${sys.appRoot}/bin/${name}`};
};

const SH = '/system/bin/sh';
const script = (sys: Sys, text: string, ...args: string[]) => sys.exec(SH, ['-c', text, 'sh', ...args]);

async function list(sys: Sys, dir: string): Promise<string[]> {
  const res = await sys.exec('/system/bin/ls', ['-1A', '--', dir]);
  return res.exitCode === 0 ? res.stdout.split('\n').filter(Boolean) : [];
}

const exists = async (sys: Sys, path: string) => (await sys.exec('/system/bin/ls', ['-d', '--', path])).exitCode === 0;

const remove = (sys: Sys, ...files: string[]) => sys.exec('/system/bin/rm', ['-f', '--', ...files]);

// ---- Temporary files -------------------------------------------------------

// A run that Android ended leaves them behind: hidden from the list, readable by extensions.
const TEMPORARY = /^\.picked-|^\.brcode-|\.brcode-\d+$/;
/** Paths this run may still read. */
const inUse = new Set<string>();
/** Open pickers: their copy exists before its name is known here. */
let picking = 0;
const swept = new Set<string>();

// Sweeps and config writes take turns, so a sweep never sees a write's files.
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const result = turn.then(task);
  turn = result.catch(() => {});
  return result;
}

async function sweep(sys: Sys): Promise<void> {
  const {dir} = paths(sys);
  const names = await list(sys, dir);
  const stale = names
    .filter(name => TEMPORARY.test(name) && !(picking && name.startsWith('.picked-')))
    .map(name => `${dir}/${name}`)
    .filter(path => !inUse.has(path));
  if (stale.length) {
    await remove(sys, ...stale);
  }
}

/** Before the first read of the folder in a run. */
export function sweepOnce(sys: Sys): Promise<void> {
  const {dir} = paths(sys);
  if (swept.has(dir)) {
    return turn.then(() => {});
  }
  swept.add(dir);
  return inTurn(() => sweep(sys));
}

const configFs = (sys: Sys): ConfigFs => ({read: path => sys.read(path), list: dir => list(sys, dir)});

/** The names to list. Also tells the editor which included files it may open. */
export async function machines(sys: Sys): Promise<string[]> {
  const {config, home} = paths(sys);
  const included: string[] = [];
  const names = await hostNames(config, home, configFs(sys), (path, text) => {
    if (path.startsWith(`${home}/`) && !text.includes('PRIVATE KEY-----')) {
      included.push(path);
    }
  });
  allowIncluded(included);
  return names;
}

async function sshG(sys: Sys, name: string): Promise<string[]> {
  if (name.startsWith('-')) {
    throw new Error(`Not a host name: ${name}`);
  }
  const res = await sys.exec(paths(sys).bin('ssh'), ['-G', '--', name]);
  if (res.exitCode !== 0) {
    throw new Error(res.stderr.trim() || `ssh -G failed (${res.exitCode})`);
  }
  return res.stdout.split('\n');
}

/** `ssh -G`: what OpenSSH itself would use for this name. Keys are lower case; the first value of each. */
export async function resolve(sys: Sys, name: string): Promise<{[key: string]: string}> {
  const out: {[key: string]: string} = {};
  for (const line of await sshG(sys, name)) {
    const at = line.indexOf(' ');
    if (at > 0) {
      out[line.slice(0, at)] ??= line.slice(at + 1);
    }
  }
  return out;
}

export type ConfigError = {message: string; detail: string};

/** OpenSSH reads the whole file for any name, so one made-up name shows its errors. */
export async function configError(sys: Sys): Promise<ConfigError | null> {
  const res = await sys.exec(paths(sys).bin('ssh'), ['-G', '--', 'brcode-config-check']);
  if (res.exitCode === 0) {
    return null;
  }
  const detail = res.stderr.trim().split('\n')[0] ?? '';
  const at = /^(.*?):? line (\d+)/.exec(detail);
  const file = at && !at[1].endsWith('/config') ? ` of ${at[1].split('/').pop()}` : '';
  const where = at ? ` on line ${at[2]}${file}` : '';
  return {message: `The SSH configuration file has an error${where}`, detail};
}

// Appends $2 to $1 through a new file beside it, so every old byte stays and a crash leaves the old file.
export const APPEND_SCRIPT = `set -e; umask 077
f=$1; if [ -L "$f" ]; then f=$(readlink -f "$f"); fi
t="$f.brcode-$$"
trap 'rm -f "$t" "$2"' EXIT
if [ -e "$f" ]; then cat "$f" > "$t"; if [ -n "$(tail -c1 "$t")" ]; then echo >> "$t"; fi; else : > "$t"; fi
cat "$2" >> "$t"
chmod 600 "$t"
mv "$t" "$f"`;

/** false: a machine with that name is already there. */
export async function addHost(sys: Sys, host: NewHost, key?: string): Promise<boolean> {
  if ((await machines(sys)).includes(host.name)) {
    return false;
  }
  const {dir, config} = paths(sys);
  const entry = `${dir}/.brcode-entry`;
  const res = await inTurn(async () => {
    await sys.write(entry, hostEntry(host, key));
    return script(sys, APPEND_SCRIPT, config, entry);
  });
  if (res.exitCode !== 0) {
    throw new Error(res.stderr.trim() || 'Could not write the SSH configuration file');
  }
  return true;
}

export async function ensureConfig(sys: Sys): Promise<void> {
  await script(sys, 'umask 077; [ -e "$1" ] || : > "$1"', paths(sys).config);
}

// ---- Keys -----------------------------------------------------------------

export type Key = {name: string; type: string};

const PRIVATE_KEY = /^\uFEFF?-----BEGIN (?:OPENSSH |RSA |EC |DSA |ENCRYPTED )?PRIVATE KEY-----/;
const PUBLIC_LINE = /^(?:ssh|ecdsa|sk)-\S+ [A-Za-z0-9+/=]+(?: [^\r\n]*)?$/;

/** The names ssh tries without being told. */
export const DEFAULT_KEYS = ['id_rsa', 'id_ecdsa', 'id_ecdsa_sk', 'id_ed25519', 'id_ed25519_sk'];

export async function keys(sys: Sys): Promise<Key[]> {
  const {dir, bin} = paths(sys);
  const out: Key[] = [];
  for (const name of (await list(sys, dir)).filter(isKeyName).sort()) {
    const text = await sys.read(`${dir}/${name}`).catch(() => null);
    if (!text || !PRIVATE_KEY.test(text)) {
      continue;
    }
    const pub = (await sys.read(`${dir}/${name}.pub`).catch(() => null))?.split(' ')[0];
    let type = pub?.replace(/^sk-/, '').replace(/@.*/, '').replace(/^ssh-/, '').split('-')[0].toUpperCase();
    if (!type) {
      // The new key format shows its type without the passphrase.
      const res = await sys.exec(bin('ssh-keygen'), ['-l', '-f', `${dir}/${name}`]);
      type = /\(([A-Z0-9-]+)\)\s*$/.exec(res.stdout)?.[1] ?? '';
    }
    out.push({name, type});
  }
  return out;
}

/** base, else base_2, base_3... */
export async function freeKeyName(sys: Sys, base: string): Promise<string> {
  const taken = new Set(await list(sys, paths(sys).dir));
  let name = base;
  for (let n = 2; taken.has(name) || taken.has(`${name}.pub`); n++) {
    name = `${base}_${n}`;
  }
  return name;
}

export const keyTaken = async (sys: Sys, name: string) => (await freeKeyName(sys, name)) !== name;

/** One public key line, or null when only the passphrase can give it. */
export async function publicKey(sys: Sys, name: string): Promise<string | null> {
  const {dir, bin} = paths(sys);
  let text = await sys.read(`${dir}/${name}.pub`).catch(() => null);
  if (!text) {
    const res = await sys.exec(bin('ssh-keygen'), ['-y', '-P', '', '-f', `${dir}/${name}`]);
    text = res.exitCode === 0 ? res.stdout : null;
  }
  if (text === null) {
    return null;
  }
  const line = text.trimEnd();
  if (!PUBLIC_LINE.test(line)) {
    throw new Error(`${name}.pub does not hold a public key`);
  }
  return line;
}

export async function deleteKey(sys: Sys, name: string): Promise<void> {
  if (!isKeyName(name)) {
    throw new Error('Not a key name');
  }
  const file = `${paths(sys).dir}/${name}`;
  await remove(sys, file, `${file}.pub`);
}

export const NOT_A_KEY = 'This file is not an OpenSSH private key';
const MAX_KEY_BYTES = 64 * 1024;

export type Picked = {temp: string; name: string; publicLine: string | null};

/** Picks and checks a file; null when the user left the picker. A refused file leaves nothing behind. */
export async function pickKey(sys: Sys): Promise<Picked | null> {
  const {dir, bin} = paths(sys);
  let temp: string;
  // Counted inside the sweep's turn: no later sweep can miss it.
  await inTurn(async () => {
    await sweep(sys);
    picking++;
  });
  try {
    temp = await sys.pick(dir);
    inUse.add(temp);
  } catch (err) {
    if ((err as {code?: string}).code === 'CANCELLED') {
      return null;
    }
    throw err;
  } finally {
    picking--;
  }
  try {
    const size = Number((await sys.exec('/system/bin/wc', ['-c', temp])).stdout.trim().split(/\s+/)[0]);
    const text = size <= MAX_KEY_BYTES ? await sys.read(temp) : null;
    if (text && PRIVATE_KEY.test(text)) {
      // ssh-keygen refuses a key that others can read.
      await sys.exec('/system/bin/chmod', ['600', temp]);
      const res = await sys.exec(bin('ssh-keygen'), ['-y', '-P', '', '-f', temp]);
      if (res.exitCode === 0 || /incorrect passphrase/i.test(res.stderr)) {
        const name = temp.slice(temp.lastIndexOf('/') + 1).replace(/^\.picked-/, '');
        return {temp, name, publicLine: res.exitCode === 0 ? res.stdout : null};
      }
    }
    throw new Error(NOT_A_KEY);
  } catch (err) {
    inUse.delete(temp);
    await remove(sys, temp);
    throw err;
  }
}

export async function dropPicked(sys: Sys, picked: Picked): Promise<void> {
  inUse.delete(picked.temp);
  await remove(sys, picked.temp);
}

/** false: the name is taken, and the picked copy waits for another one. */
export async function saveKey(sys: Sys, picked: Picked, name: string): Promise<boolean> {
  if (!isKeyName(name)) {
    throw new Error('Not a key name');
  }
  const file = `${paths(sys).dir}/${name}`;
  if (await keyTaken(sys, name)) {
    return false;
  }
  await sys.exec('/system/bin/mv', ['-n', picked.temp, file]);
  if (await exists(sys, picked.temp)) {
    return false;
  }
  inUse.delete(picked.temp);
  if (picked.publicLine) {
    await sys.write(`${file}.pub`, picked.publicLine);
  }
  return true;
}

// Puts the line of $3 after line $2 of $1; every other byte stays.
export const INSERT_SCRIPT = `set -e; umask 077
f=$1; if [ -L "$f" ]; then f=$(readlink -f "$f"); fi
t="$f.brcode-$$"
trap 'rm -f "$t" "$3"' EXIT
head -n "$2" "$f" > "$t"
if [ -n "$(tail -c1 "$t")" ]; then echo >> "$t"; fi
cat "$3" >> "$t"
tail -n +$(($2 + 1)) "$f" >> "$t"
chmod 600 "$t"
mv "$t" "$f"`;

/**
 * Makes ssh use this key for the host. 'listed': `ssh -G` has it already. 'no block': no "Host <name>"
 * block of its own, so nothing was written (a shared block would give the key to other machines).
 */
export async function useKeyFor(sys: Sys, host: string, key: string): Promise<'listed' | 'written' | 'no block'> {
  const {home, dir, config} = paths(sys);
  const wanted = `${dir}/${key}`;
  const used = (await sshG(sys, host))
    .filter(line => line.startsWith('identityfile '))
    .map(line => line.slice('identityfile '.length).replace(/^(~|%d)(?=\/)/, home));
  if (used.includes(wanted)) {
    return 'listed';
  }
  const files: {path: string; text: string}[] = [];
  await hostNames(config, home, configFs(sys), (path, text) => files.push({path, text}));
  for (const {path, text} of files) {
    const at = path.startsWith(`${home}/`) ? ownBlock(text, host) : null;
    if (at === null) {
      continue;
    }
    const lines = text.split('\n');
    const indent = /^[ \t]+(?=\S)/.exec(lines[at] ?? '')?.[0] ?? '    ';
    const eol = lines[at - 1].endsWith('\r') ? '\r\n' : '\n';
    const line = `${dir}/.brcode-line`;
    const res = await inTurn(async () => {
      await sys.write(line, `${indent}IdentityFile ${quoted(`~/.ssh/${key}`)}${eol}`);
      return script(sys, INSERT_SCRIPT, path, String(at), line);
    });
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || 'Could not write the SSH configuration file');
    }
    return 'written';
  }
  return 'no block';
}

// ---- Known hosts ----------------------------------------------------------

export async function removeHostKey(sys: Sys, name: string): Promise<void> {
  const {home, bin} = paths(sys);
  const config = await resolve(sys, name);
  const form = config.hostkeyalias ?? (config.port === '22' ? config.hostname : `[${config.hostname}]:${config.port}`);
  for (const listed of (config.userknownhostsfile ?? '~/.ssh/known_hosts').split(' ')) {
    const file = listed.replace(/^~(?=\/)/, home);
    if (!(await exists(sys, file))) {
      continue;
    }
    const res = await sys.exec(bin('ssh-keygen'), ['-R', form, '-f', file]);
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || 'Could not remove the saved host key');
    }
  }
}

// ---- Terminal programs -----------------------------------------------------

/**
 * A terminal on a machine: ssh, and after a lost connection (255) a wait for one line, so that the same
 * terminal connects again under its earlier text. The markers reach the app through the terminal's
 * open-URL channel (link.ts).
 */
export const HOST_SCRIPT = `n=$1; h=$2; shift 2
while :; do
  printf '\\033]7777;open;brcode-ssh:up:%s\\007Connecting to %s...\\n' "$n" "$h"
  "$@"; c=$?
  [ "$c" = 255 ] || exit "$c"
  printf '\\033]7777;open;brcode-ssh:lost:%s\\007' "$n"
  read -r line || exit "$c"
done`;

export async function hostArgs(sys: Sys, name: string, nonce: string): Promise<string[]> {
  const config = await resolve(sys, name);
  // OpenSSH's defaults: the user set no limits, so a lost connection ends ssh after 45 seconds.
  const alive =
    config.serveraliveinterval === '0' && config.serveralivecountmax === '3'
      ? ['-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3']
      : [];
  return ['-c', HOST_SCRIPT, 'ssh', nonce, name, paths(sys).bin('ssh'), ...alive, '--', name];
}

// The key goes to the server on stdin; the script there is this constant.
const REMOTE_ADD = `exec sh -c 'umask 077; read -r type blob note || exit 1; mkdir -p ~/.ssh || exit 1; f=~/.ssh/authorized_keys; touch "$f" || exit 1; grep -qF -- "$type $blob" "$f" && exit 0; if [ -n "$(tail -c1 "$f")" ]; then echo >> "$f"; fi; echo "$type $blob $note" >> "$f"'`;

export const ADD_KEY_SCRIPT = 'exec "$1" -T -o RemoteCommand=none -- "$2" "$3" < "$4"';

export async function addKeyArgs(sys: Sys, host: string, key: string): Promise<string[]> {
  if (host.startsWith('-')) {
    throw new Error(`Not a host name: ${host}`);
  }
  const {dir, bin} = paths(sys);
  const line = await publicKey(sys, key);
  if (line === null) {
    throw new Error('The public key is not there yet');
  }
  const file = `${dir}/.brcode-add.pub`;
  // ssh opens it after this returns.
  inUse.add(file);
  await sys.write(file, `${line}\n`);
  return ['-c', ADD_KEY_SCRIPT, 'sh', bin('ssh'), host, REMOTE_ADD, file];
}

// ssh-keygen asks for the passphrase on the terminal; only its output goes to the file.
export const PUBLIC_SCRIPT = 'umask 077; "$1" -y -f "$2" > "$2.pub.new" && mv "$2.pub.new" "$2.pub" || { rm -f "$2.pub.new"; exit 1; }';
