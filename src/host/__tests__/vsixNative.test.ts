/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** @jest-environment node */
import {spawnSync} from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {buildVsix} from './fixtures/vsix';

const SCRIPT = path.join(__dirname, '../vsix-unpack.js');
const ELF = '\x7fELF\x02\x01\x01';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brn-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

/** Installs a VSIX made of `files` as the app does; `target` is the build's platform. */
function install(files: Record<string, string | object>, {play = true, target}: {play?: boolean; target?: string} = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'x-'));
  const all = {'package.json': {name: 'n', publisher: 'p', version: '1.0.0', displayName: 'Shown Name', main: 'a.js'}, 'a.js': '', ...files};
  for (const [rel, body] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, 'src', rel)), {recursive: true});
    fs.writeFileSync(path.join(dir, 'src', rel), typeof body === 'string' ? body : JSON.stringify(body));
  }
  const identity = target ? `<PackageManifest><Metadata><Identity Id="n" TargetPlatform="${target}"/></Metadata></PackageManifest>` : '<x/>';
  const vsix = path.join(dir, 'e.vsix');
  fs.writeFileSync(vsix, buildVsix(path.join(dir, 'src'), identity));
  const out = path.join(dir, 'out');
  const res = spawnSync(process.execPath, [SCRIPT, 'install', vsix, out], {
    encoding: 'utf8',
    env: {...process.env, BRCODE_FLAVOR: play ? 'play' : 'full'},
  });
  const result = JSON.parse(res.stdout);
  const staged = path.join(out, result.staging);
  return {result, dir: staged, has: (rel: string) => fs.existsSync(path.join(staged, rel))};
}

const NATIVE_PROGRAM = {'resources/bin/tool': ELF};

test('play installs a per-platform build that needs a program, with a marker in its place', () => {
  const {result, dir} = install(NATIVE_PROGRAM, {target: 'alpine-arm64'});
  expect(result.needsNative).toBe(true);
  expect(fs.readFileSync(path.join(dir, 'resources/bin/tool'), 'utf8')).toBe('BRCODE_NATIVE_BLOCKED\n');
});

test('full keeps every file', () => {
  const {result, dir} = install(NATIVE_PROGRAM, {play: false, target: 'alpine-arm64'});
  expect(fs.readFileSync(path.join(dir, 'resources/bin/tool'), 'latin1')).toBe(ELF);
  expect(result.needsNative).toBe(false);
});

test.each([undefined, 'universal', 'web'])('a %s build does not need its native files', target => {
  const {result, has} = install({'node_modules/a/build/x.node': ELF, 'lib/y.so': ELF, 'lib/z.so.1': ELF, 'lib/t.so': 'text'}, {target});
  expect(result.needsNative).toBe(false);
  // A library is left out; an addon keeps its name, so that loading it says why.
  expect([has('node_modules/a/build/x.node'), has('lib/y.so'), has('lib/z.so.1'), has('lib/t.so')]).toEqual([true, false, false, true]);
});

test('an optional dependency is not needed', () => {
  const {result} = install(
    {'node_modules/ws/package.json': {optionalDependencies: {bufferutil: '1'}}, 'node_modules/bufferutil/package.json': {}, 'node_modules/bufferutil/x.node': ELF},
    {target: 'linux-arm64'},
  );
  expect(result.needsNative).toBe(false);
});

test('an optional dependency that is a per-platform binary is needed', () => {
  const {result} = install(
    {
      'node_modules/esbuild/package.json': {optionalDependencies: {'@esbuild/linux-arm64': '1'}},
      'node_modules/@esbuild/linux-arm64/package.json': {os: ['linux'], cpu: ['arm64']},
      'node_modules/@esbuild/linux-arm64/bin/esbuild': ELF,
    },
    {target: 'linux-arm64'},
  );
  expect(result.needsNative).toBe(true);
});

test('a per-platform build with no native file needs none', () => {
  expect(install({}, {target: 'linux-arm64'}).result.needsNative).toBe(false);
});
