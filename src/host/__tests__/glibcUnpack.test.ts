/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** @jest-environment node */
import {spawnSync} from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const script = path.join(__dirname, '../glibc-unpack.js');
// 4 xz blocks; libreal.so.6 is a real file, liblink.so.6 -> ../../lib/.../liblink.so.6.0.30 -> libreal.so.6, libother.so.1 via lib/libother.so.1.
const deb = path.join(__dirname, 'fixtures/glibc-fixture.deb');
const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'glibc-unpack-'));
});
afterEach(() => fs.rmSync(root, {recursive: true, force: true}));

const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});

it('unpacks real files and follows symlinks inside the archive', () => {
  expect(run('unpack', root, deb, 'libreal.so.6,liblink.so.6,libother.so.1').status).toBe(0);
  const lib = `${root}/glibc.tmp/lib`;
  expect(sha(`${lib}/libreal.so.6`)).toBe('5f6148871dec49dabf47cf355573a3f52152ab69496b08469cd7a5985e438ecd');
  expect(sha(`${lib}/liblink.so.6`)).toBe(sha(`${lib}/libreal.so.6`));
  expect(sha(`${lib}/libother.so.1`)).toBe('0705557c920d3fcb75287acf2e1b2aceebc2c7bc2a56214381bd77cc89ca4861');
  expect(fs.lstatSync(`${lib}/liblink.so.6`).isSymbolicLink()).toBe(false);
});

it('fails on a missing file or a deb that is not one', () => {
  const missing = run('unpack', root, deb, 'libnope.so.1');
  expect(missing.status).toBe(3);
  expect(missing.stderr).toMatch(/UNPACK: libnope.so.1 is not in/);
  const bad = path.join(root, 'bad.deb');
  fs.writeFileSync(bad, 'nothing');
  expect(run('unpack', root, bad, 'libreal.so.6').stderr).toMatch(/not a deb/);
});

it('commit replaces an old glibc dir with glibc.tmp; discard removes glibc.tmp', () => {
  fs.mkdirSync(`${root}/glibc`);
  fs.writeFileSync(`${root}/glibc/old`, 'x');
  fs.mkdirSync(`${root}/glibc.tmp`);
  fs.writeFileSync(`${root}/glibc.tmp/VERSION`, 'v\n');
  expect(run('commit', root).status).toBe(0);
  expect(fs.readdirSync(`${root}/glibc`)).toEqual(['VERSION']);
  expect(fs.existsSync(`${root}/glibc.tmp`)).toBe(false);
  fs.mkdirSync(`${root}/glibc.tmp`);
  expect(run('discard', root).status).toBe(0);
  expect(fs.existsSync(`${root}/glibc.tmp`)).toBe(false);
});
