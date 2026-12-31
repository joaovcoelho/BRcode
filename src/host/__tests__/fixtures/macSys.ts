/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The SSH service on this machine's own OpenSSH, sh and toybox-like tools, in a throwaway app folder.
// ssh gets -F: without it, it reads the real user's ~/.ssh.

import {execFileSync, spawnSync} from 'child_process';
import {chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'fs';
import {tmpdir} from 'os';
import type {Sys} from '../../ssh/ssh';

const tool = (name: string) =>
  [`/usr/bin/${name}`, `/bin/${name}`].find(existsSync) ?? name;

// The folders hold test keys: none outlives its test.
const made: string[] = [];
afterEach(() => made.splice(0).forEach(dir => rmSync(dir, {recursive: true, force: true})));

export function macSys() {
  const appRoot = mkdtempSync(`${tmpdir()}/brcode-ssh-`);
  made.push(appRoot);
  const home = `${appRoot}/home`;
  const dir = `${home}/.ssh`;
  mkdirSync(dir, {recursive: true, mode: 0o700});
  const config = `${dir}/config`;
  const calls: string[][] = [];
  const picks: (string | null)[] = [];
  const sys: Sys = {
    appRoot,
    exec: async (file, args) => {
      calls.push([file, ...args]);
      const name = file.split('/').pop()!;
      const all = name === 'ssh' ? ['-F', existsSync(config) ? config : '/dev/null', ...args] : args;
      const res = spawnSync(tool(name), all, {
        encoding: 'utf8',
        env: {PATH: '/usr/bin:/bin', HOME: home},
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return {stdout: res.stdout, stderr: res.stderr, exitCode: res.status ?? -1};
    },
    read: async path => (existsSync(path) ? readFileSync(path, 'utf8') : null),
    write: async (path, text) => {
      writeFileSync(`${path}.tmp`, text);
      renameSync(`${path}.tmp`, path);
    },
    pick: async into => {
      const from = picks.shift();
      if (!from) {
        throw Object.assign(new Error('picker cancelled'), {code: 'CANCELLED'});
      }
      const to = `${into}/.picked-${from.split('/').pop()}`;
      writeFileSync(to, readFileSync(from));
      return to;
    },
  };
  const keygen = (path: string, passphrase = '', ...more: string[]) => {
    execFileSync(tool('ssh-keygen'), ['-q', '-t', 'ed25519', '-C', 'test', '-N', passphrase, ...more, '-f', path]);
    chmodSync(path, 0o600);
  };
  return {sys, appRoot, home, dir, config, calls, picks, keygen};
}
