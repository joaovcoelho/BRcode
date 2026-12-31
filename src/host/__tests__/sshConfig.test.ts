/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {readFileSync, readdirSync, statSync, writeFileSync, mkdirSync} from 'fs';
import {isKeyName, parseSshCommand, hostEntry, words} from '../ssh/config';
import {allowFiles, inAllowedFolder} from '../../core/files';
import {sshEditorFile} from '../ssh/editorFiles';
import {addHost, addKeyArgs, configError, hostArgs, machines, removeHostKey, resolve, useKeyFor} from '../ssh/ssh';
import {macSys} from './fixtures/macSys';

test('US2-AC1: the typed line produces the entry, and every byte already in the file stays unchanged', async () => {
  const {sys, config, dir} = macSys();
  // Not UTF-8, CRLF and no newline at the end: none of it may change.
  const before = Buffer.concat([Buffer.from('# caf'), Buffer.from([0xe9]), Buffer.from('\r\nHost old\r\n  User a')]);
  writeFileSync(config, before, {mode: 0o644});
  await expect(addHost(sys, parseSshCommand('ssh ana@10.0.2.2 -p 2222')!)).resolves.toBe(true);
  const after = readFileSync(config);
  expect(after.subarray(0, before.length)).toEqual(before);
  expect(after.subarray(before.length).toString()).toBe(
    '\n\nHost 10.0.2.2\n    HostName 10.0.2.2\n    User ana\n    Port 2222\n',
  );
  expect(statSync(config).mode & 0o777).toBe(0o600);
  expect(readdirSync(dir)).toEqual(['config']);
  await expect(resolve(sys, '10.0.2.2')).resolves.toMatchObject({user: 'ana', hostname: '10.0.2.2', port: '2222'});
});

test('US2-AC3: machines written by hand appear, from both files, with no row for *', async () => {
  const {sys, config, dir} = macSys();
  mkdirSync(`${dir}/more.d`);
  writeFileSync(`${dir}/more.d/gpu.conf`, 'Host="gpu" !no *.lan -x\n  HostName 1.2.3.4\nMatch host gpu\n  User m\n');
  writeFileSync(config, '# mine\r\nhost home\r\n HostName=192.168.1.20\r\nHost build\nHost *\n  Compression yes\nInclude more.d/*.conf missing\n');
  await expect(machines(sys)).resolves.toEqual(['home', 'build', 'gpu']);
});

test('US2-AC5: a line that is not a connection gives no entry', () => {
  for (const line of [
    'ssh -p', '', 'ls', 'ssh', 'ssh host uptime', 'ssh a b', 'ssh -p x host', 'ssh -p 70000 host', 'ssh -- host',
    'ssh -o Host=evil host', 'ssh -o "Include /sdcard/x" host', 'ssh -oMatch=all host', 'ssh host\nProxyCommand=x',
    'ssh *', 'ssh "a host"', 'ssh -E log host', 'ssh a@b@-c', 'ssh -l "a b" host', 'ssh "host',
  ]) {
    expect([line, parseSshCommand(line)]).toEqual([line, null]);
  }
});

test('the options an entry can hold become its lines, typed ones first', () => {
  const host = parseSshCommand('ssh -AC -i ~/k -J jump -L 8080:localhost:80 -o "ProxyCommand nc %h %p" -lbob example.com');
  expect(host).toBeNull(); // -AC: one letter at a time
  const full = parseSshCommand('ssh -A -i ~/k -J jump -L 8080:localhost:80 -D 1080 -o "ProxyCommand nc %h %p" -lbob example.com')!;
  expect(full.hasKey).toBe(true);
  expect(full.lines).toEqual([
    'ForwardAgent yes', 'IdentityFile ~/k', 'ProxyJump jump', 'LocalForward 8080 localhost:80', 'DynamicForward 1080',
    'ProxyCommand nc %h %p', 'HostName example.com', 'User bob',
  ]);
  expect(parseSshCommand('ssh ssh://ana@[fe80::1]:2200')!.lines).toEqual(['HostName fe80::1', 'User ana', 'Port 2200']);
  expect(hostEntry({name: 'h', lines: ['HostName h'], hasKey: false}, 'my key')).toBe(
    '\nHost h\n    HostName h\n    IdentityFile "~/.ssh/my key"\n',
  );
  expect(words("a 'b c' d\\ e # f")).toEqual(['a', 'b c', 'd e']);
});

test('a key name is a plain file name', () => {
  for (const name of ['', '.hidden', '-f', '../x', 'a/b', 'a\nb', 'a"b', '%d', '$HOME', 'config', 'known_hosts', 'authorized_keys', 'id.pub']) {
    expect([name, isKeyName(name)]).toEqual([name, false]);
  }
  expect(isKeyName('work_key 2')).toBe(true);
});

test('US2-AC7: the error names OpenSSH\'s line, and goes away with it', async () => {
  const {sys, config} = macSys();
  writeFileSync(config, 'Host a\n  User x\n  Prot 2222\n');
  await expect(configError(sys)).resolves.toMatchObject({message: 'The SSH configuration file has an error on line 3'});
  writeFileSync(config, 'Host a\n  User x\n');
  await expect(configError(sys)).resolves.toBeNull();
});

test('keep-alive limits are passed only when the configuration sets none, and names never become options', async () => {
  const {sys, config} = macSys();
  writeFileSync(config, 'Host mine\n  ServerAliveInterval 100\nHost other\n  HostName o\n');
  await expect(hostArgs(sys, 'other', 'n')).resolves.toEqual(
    expect.arrayContaining(['-o', 'ServerAliveInterval=15', 'ServerAliveCountMax=3', '--', 'other']),
  );
  await expect(hostArgs(sys, 'mine', 'n')).resolves.not.toContain('ServerAliveInterval=15');
  await expect(resolve(sys, '-oProxyCommand=id')).rejects.toThrow('Not a host name');
  await expect(addKeyArgs(sys, '-oProxyCommand=id', 'k')).rejects.toThrow('Not a host name');
});

test('US2-AC9: removing a saved host key keeps the keys of other machines', async () => {
  const {sys, config, dir, keygen} = macSys();
  keygen(`${dir}/server`);
  const key = readFileSync(`${dir}/server.pub`, 'utf8').split(' ').slice(0, 2).join(' ');
  // ssh takes ~ from the password database, so the test names the file.
  writeFileSync(config, `Host *\n  UserKnownHostsFile ${dir}/known_hosts\nHost home\n  HostName 10.0.2.2\n  Port 2222\n`);
  writeFileSync(`${dir}/known_hosts`, `[10.0.2.2]:2222 ${key}\n10.0.2.2 ${key}\nother ${key}\n`);
  await removeHostKey(sys, 'home');
  expect(readFileSync(`${dir}/known_hosts`, 'utf8')).toBe(`10.0.2.2 ${key}\nother ${key}\n`);
});

test('the editor opens the configuration, its includes and public keys, and never a private key', async () => {
  const {sys, config, dir, keygen} = macSys();
  allowFiles(sshEditorFile(dir));
  keygen(`${dir}/id_ed25519`);
  writeFileSync(`${dir}/work.conf`, 'Host work\n');
  // A pattern that matches the keys too.
  writeFileSync(config, 'Include *\n');
  await machines(sys);
  for (const name of ['config', 'work.conf', 'id_ed25519.pub']) {
    expect([name, inAllowedFolder(`${dir}/${name}`)]).toEqual([name, true]);
  }
  expect(inAllowedFolder(`${dir}/id_ed25519`)).toBe(false);
});

test('US3-AC3: a key ssh does not try by itself gets an IdentityFile line in that host\'s block, and nothing else changes', async () => {
  const {sys, config} = macSys();
  const head = Buffer.concat([Buffer.from('# caf'), Buffer.from([0xe9]), Buffer.from('\r\nHost other\r\n  User o\r\nHost home\r\n')]);
  const tail = Buffer.from('  HostName 10.0.2.2\r\nHost a b\r\n  User s');
  writeFileSync(config, Buffer.concat([head, tail]));
  await expect(useKeyFor(sys, 'home', 'work_key')).resolves.toBe('written');
  expect(readFileSync(config)).toEqual(Buffer.concat([head, Buffer.from('  IdentityFile ~/.ssh/work_key\r\n'), tail]));
  const written = readFileSync(config);
  // Already in `ssh -G`, a default key, and a block shared with another machine: all leave the file alone.
  await expect(useKeyFor(sys, 'home', 'work_key')).resolves.toBe('listed');
  await expect(useKeyFor(sys, 'other', 'id_ed25519')).resolves.toBe('listed');
  await expect(useKeyFor(sys, 'a', 'work_key')).resolves.toBe('no block');
  expect(readFileSync(config)).toEqual(written);
});

test('the line is added when the Host line is the last one and has no newline', async () => {
  const {sys, config} = macSys();
  writeFileSync(config, 'Host home');
  await expect(useKeyFor(sys, 'home', 'work_key')).resolves.toBe('written');
  expect(readFileSync(config, 'utf8')).toBe('Host home\n    IdentityFile ~/.ssh/work_key\n');
});
