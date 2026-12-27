/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Extension state (globalState / workspaceState) through the real vendor MainThreadStorage and
// ExtensionStorageService over our JSON-file storage. The vendor TS does not load under the RN
// Jest preset, so state.ts is bundled with the vendor esbuild (as build-eh.js does) and run in
// plain Node. Skips when the vendor submodule is absent, fails instead when BRCODE_REQUIRE_EH=1.

import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {pathToFileURL} from 'url';

const ROOT = path.resolve(__dirname, '../../..');
const {loadEsbuild} = require('../../../scripts/eh-deps.js');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));

if (!HAVE_VENDOR && process.env.BRCODE_REQUIRE_EH === '1') {
  throw new Error('BRCODE_REQUIRE_EH=1 but vendor/vscode is absent (run git submodule update --init)');
}
if (!HAVE_VENDOR) {
  console.log('extension state tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

let tmp = '';
let bundle = '';

/**
 * Runs `body` in Node with `open(posixRoot)`, `dir`, `fs` and `logs` (what state.ts logged) in
 * scope; returns what it prints as JSON. An unhandled rejection fails the run.
 */
function run(dir: string, body: string): any {
  const code = `import * as fs from 'fs';
import {createStorage} from ${JSON.stringify(pathToFileURL(bundle).href)};
const dir = ${JSON.stringify(dir)};
const logs = [];
const ctx = {getProxy: () => ({$acceptValue() {}})};
const open = async root => { const s = await createStorage(dir, root, t => logs.push(t)); return {s, main: s.createMainThread(ctx)}; };
${body}`;
  // A run that never calls close() stays alive on the vendor idle-flush timer; fail, do not hang.
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

const parse = (v: string | null) => v && JSON.parse(v);

(HAVE_VENDOR ? describe : describe.skip)('extension storage', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brs-'));
    bundle = path.join(tmp, 'state.mjs');
    loadEsbuild().buildSync({
      entryPoints: [path.join(ROOT, 'src/sidecar/state.ts')],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      logLevel: 'warning',
      tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
    });
  });

  afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

  const fresh = () => fs.mkdtempSync(path.join(tmp, 'd'));
  const workspaceDirs = (dir: string) => fs.readdirSync(path.join(dir, 'workspaceStorage'));

  test('the storage hands out the dialog that extension messages use', () => {
    const out = run(fresh(), `const {s} = await open('/w/ws1');
const ran = s.dialog.withSource({id: 'pub.ext'}, () => 'ran');
await s.storage.close();
console.log(JSON.stringify(ran));`);
    expect(out).toBe('ran');
  });

  test('$setValue then $initializeExtensionStorage returns the written value', () => {
    const out = run(fresh(), `const {s, main} = await open('/w/ws1');
await main.$setValue(true, 'pub.ext', {count: 1});
const value = await main.$initializeExtensionStorage(true, 'pub.ext');
await s.storage.close();
console.log(JSON.stringify(value));`);
    expect(JSON.parse(out)).toEqual({count: 1});
  });

  test('a missing extension returns undefined', () => {
    const out = run(fresh(), `const {s, main} = await open('/w/ws1');
const value = await main.$initializeExtensionStorage(true, 'pub.none');
await s.storage.close();
console.log(JSON.stringify(value === undefined));`);
    expect(out).toBe(true);
  });

  test('global and workspace state are separate; two workspaces with the same folder name keep separate state', () => {
    const dir = fresh();
    const out = run(dir, `const a = await open('/a/proj');
await a.main.$setValue(true, 'pub.ext', {g: 1});
await a.main.$setValue(false, 'pub.ext', {w: 'A'});
await a.s.storage.close();
const b = await open('/b/proj');
const res = [await b.main.$initializeExtensionStorage(true, 'pub.ext'), await b.main.$initializeExtensionStorage(false, 'pub.ext')];
await b.main.$setValue(false, 'pub.ext', {w: 'B'});
await b.s.storage.close();
const a2 = await open('/a/proj');
res.push(await a2.main.$initializeExtensionStorage(false, 'pub.ext'));
await a2.s.storage.close();
console.log(JSON.stringify(res));`);
    expect(out.map(parse)).toEqual([{g: 1}, null, {w: 'A'}]);
    expect(workspaceDirs(dir)).toEqual([expect.stringMatching(/^[0-9a-f]{16}$/), expect.stringMatching(/^[0-9a-f]{16}$/)]);
  });

  test('state survives a restart: a new service over the same dir reads it back', () => {
    const dir = fresh();
    run(dir, `const {s, main} = await open('/w/ws1');
await main.$setValue(true, 'pub.ext', {g: true});
await main.$setValue(false, 'pub.ext', {w: true});
await s.storage.close();
console.log('null');`);
    const out = run(dir, `const {s, main} = await open('/w/ws1');
const res = [await main.$initializeExtensionStorage(true, 'pub.ext'), await main.$initializeExtensionStorage(false, 'pub.ext')];
await s.storage.close();
console.log(JSON.stringify(res));`);
    expect(out.map(parse)).toEqual([{g: true}, {w: true}]);
  });

  // The app stops the sidecar with SIGKILL: no exit handler runs, so each write must be on disk.
  test('a write is on disk at once, without close()', () => {
    const dir = fresh();
    run(dir, `const {main} = await open('/w/ws1');
await main.$setValue(true, 'pub.ext', {g: 1});
await main.$setValue(false, 'pub.ext', {w: 1});
console.log('null');
process.exit(0);`);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'globalStorage/state.json'), 'utf8'))['pub.ext']).toBe('{"g":1}');
    const [ws] = workspaceDirs(dir);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'workspaceStorage', ws, 'state.json'), 'utf8'))['pub.ext']).toBe('{"w":1}');
  });

  test('files are written atomically: valid JSON, no .tmp left behind', () => {
    const dir = fresh();
    run(dir, `const {s, main} = await open('/w/ws1');
await main.$setValue(true, 'pub.ext', {g: 1});
await main.$setValue(false, 'pub.ext', {w: 1});
await s.storage.close();
console.log('null');`);
    const files = fs.readdirSync(dir, {recursive: true}).map(String).sort();
    const [ws] = workspaceDirs(dir);
    expect(files).toEqual(['globalStorage', 'globalStorage/state.json', 'workspaceStorage', `workspaceStorage/${ws}`, `workspaceStorage/${ws}/state.json`]);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'globalStorage/state.json'), 'utf8'))['pub.ext']).toBe('{"g":1}');
  });

  test('a corrupt file is moved to state.json.bad and logged; state starts empty', () => {
    const dir = fresh();
    fs.mkdirSync(path.join(dir, 'globalStorage'));
    fs.writeFileSync(path.join(dir, 'globalStorage/state.json'), '{bad');
    const out = run(dir, `const {s, main} = await open('/w/ws1');
const before = await main.$initializeExtensionStorage(true, 'pub.ext');
await main.$setValue(true, 'pub.ext', {g: 1});
await s.storage.close();
console.log(JSON.stringify({before: before ?? null, logs}));`);
    expect(out.before).toBeNull();
    expect(out.logs).toEqual([expect.stringContaining('state.json.bad')]);
    expect(fs.readFileSync(path.join(dir, 'globalStorage/state.json.bad'), 'utf8')).toBe('{bad');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'globalStorage/state.json'), 'utf8'))['pub.ext']).toBe('{"g":1}');
  });

  const asRoot = process.getuid?.() === 0;

  (asRoot ? test.skip : test)('an unreadable file fails the load and is left untouched', () => {
    const dir = fresh();
    const file = path.join(dir, 'globalStorage/state.json');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, '{"pub.ext":"{\\"g\\":1}"}');
    fs.chmodSync(file, 0o000);
    try {
      const out = run(dir, `try { await open('/w/ws1'); console.log('"loaded"'); } catch (e) { console.log(JSON.stringify(e.code)); }`);
      expect(out).toBe('EACCES');
    } finally {
      fs.chmodSync(file, 0o600);
    }
    expect(fs.readFileSync(file, 'utf8')).toBe('{"pub.ext":"{\\"g\\":1}"}');
  });

  (asRoot ? test.skip : test)('a failed write is logged, not an unhandled rejection; the value stays in memory', () => {
    const dir = fresh();
    const global = path.join(dir, 'globalStorage');
    const out = run(dir, `const {s, main} = await open('/w/ws1');
await main.$setValue(true, 'pub.ext', {g: 1});
fs.chmodSync(${JSON.stringify(global)}, 0o500);
await main.$setValue(true, 'pub.ext', {g: 2});
const value = await main.$initializeExtensionStorage(true, 'pub.ext');
await new Promise(r => setTimeout(r, 50));
fs.chmodSync(${JSON.stringify(global)}, 0o700);
await s.storage.close();
console.log(JSON.stringify({value, logs}));`);
    expect(JSON.parse(out.value)).toEqual({g: 2});
    expect(out.logs).toEqual([expect.stringContaining('EACCES')]);
    expect(JSON.parse(fs.readFileSync(path.join(global, 'state.json'), 'utf8'))['pub.ext']).toBe('{"g":2}');
    expect(fs.readdirSync(global)).toEqual(['state.json']);
  });
});
