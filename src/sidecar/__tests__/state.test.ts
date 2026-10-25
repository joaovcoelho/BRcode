/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Extension state (globalState / workspaceState) through the real vendor MainThreadStorage and
// ExtensionStorageService over our JSON-file storage. The vendor TS does not load under the RN
// Jest preset, so state.ts is bundled with the vendor esbuild (as build-eh.js does) and run in
// plain Node. Skips when the vendor build deps are absent, fails instead when BRCODE_REQUIRE_EH=1.

import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {pathToFileURL} from 'url';

const ROOT = path.resolve(__dirname, '../../..');
const ESBUILD = path.join(ROOT, 'vendor/vscode/build/node_modules/esbuild');
const HAVE_ESBUILD = fs.existsSync(ESBUILD);

if (!HAVE_ESBUILD && process.env.BRCODE_REQUIRE_EH === '1') {
  throw new Error(`BRCODE_REQUIRE_EH=1 but ${ESBUILD} is absent (run vendor npm ci)`);
}
if (!HAVE_ESBUILD) {
  console.log(`extension state tests skipped: ${ESBUILD} is absent (run vendor npm ci)`);
}

let tmp = '';
let bundle = '';

/** Runs `body` in Node with createStorage and `dir` in scope; returns what it prints as JSON. */
function run(dir: string, body: string): any {
  const code = `import {createStorage} from ${JSON.stringify(pathToFileURL(bundle).href)};
const dir = ${JSON.stringify(dir)};
const ctx = {getProxy: () => ({$acceptValue() {}})};
const open = async ws => { const s = await createStorage(dir, ws); return {s, main: s.createMainThread(ctx)}; };
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8'}));
}

(HAVE_ESBUILD ? describe : describe.skip)('extension storage', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brs-'));
    bundle = path.join(tmp, 'state.mjs');
    require(ESBUILD).buildSync({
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

  test('$setValue then $initializeExtensionStorage returns the written value', () => {
    const out = run(fresh(), `const {s, main} = await open('ws1');
await main.$setValue(true, 'pub.ext', {count: 1});
const value = await main.$initializeExtensionStorage(true, 'pub.ext');
await s.storage.close();
console.log(JSON.stringify(value));`);
    expect(JSON.parse(out)).toEqual({count: 1});
  });

  test('a missing extension returns undefined', () => {
    const out = run(fresh(), `const {s, main} = await open('ws1');
const value = await main.$initializeExtensionStorage(true, 'pub.none');
await s.storage.close();
console.log(JSON.stringify(value === undefined));`);
    expect(out).toBe(true);
  });

  test('global and workspace state are separate; two workspaces keep separate state', () => {
    const out = run(fresh(), `const a = await open('wsA');
await a.main.$setValue(true, 'pub.ext', {g: 1});
await a.main.$setValue(false, 'pub.ext', {w: 'A'});
await a.s.storage.close();
const b = await open('wsB');
const res = [await b.main.$initializeExtensionStorage(true, 'pub.ext'), await b.main.$initializeExtensionStorage(false, 'pub.ext')];
await b.main.$setValue(false, 'pub.ext', {w: 'B'});
await b.s.storage.close();
const a2 = await open('wsA');
res.push(await a2.main.$initializeExtensionStorage(false, 'pub.ext'));
await a2.s.storage.close();
console.log(JSON.stringify(res));`);
    expect(out.map((v: string | null) => v && JSON.parse(v))).toEqual([{g: 1}, null, {w: 'A'}]);
  });

  test('state survives a restart: a new service over the same dir reads it back', () => {
    const dir = fresh();
    run(dir, `const {s, main} = await open('ws1');
await main.$setValue(true, 'pub.ext', {g: true});
await main.$setValue(false, 'pub.ext', {w: true});
await s.storage.close();
console.log('null');`);
    const out = run(dir, `const {s, main} = await open('ws1');
const res = [await main.$initializeExtensionStorage(true, 'pub.ext'), await main.$initializeExtensionStorage(false, 'pub.ext')];
await s.storage.close();
console.log(JSON.stringify(res));`);
    expect(out.map((v: string) => JSON.parse(v))).toEqual([{g: true}, {w: true}]);
  });

  test('files are written atomically: valid JSON, no .tmp left behind', () => {
    const dir = fresh();
    run(dir, `const {s, main} = await open('ws1');
await main.$setValue(true, 'pub.ext', {g: 1});
await main.$setValue(false, 'pub.ext', {w: 1});
await s.storage.close();
console.log('null');`);
    const files = fs.readdirSync(dir, {recursive: true}).map(String).sort();
    expect(files).toEqual(['globalStorage', 'globalStorage/state.json', 'workspaceStorage', 'workspaceStorage/ws1', 'workspaceStorage/ws1/state.json']);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'globalStorage/state.json'), 'utf8'))['pub.ext']).toBe('{"g":1}');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'workspaceStorage/ws1/state.json'), 'utf8'))['pub.ext']).toBe('{"w":1}');
  });
});
