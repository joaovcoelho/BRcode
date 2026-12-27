/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// The shared vendor InstantiationService. Bundled with the vendor esbuild and run in plain Node
// (see state.test.ts). Skips when the vendor submodule is absent, fails with BRCODE_REQUIRE_EH=1.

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
  console.log('services tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

let tmp = '';
let bundle = '';

/** Bundles a tiny entry that re-exports services.ts and the vendor ids, then runs `body` in Node. */
function run(body: string): any {
  const code = `import * as fs from 'fs';
import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const dir = ${JSON.stringify(tmp)};
const asked = [];
const answers = {};
const s = V.createServices({stateDir: dir, posixRoot: '/w/ws', ask: async (name, args) => { asked.push([name, args]); const a = answers[name]; if (a instanceof Error) throw a; return a ?? null; }, log: () => {}, extensionIds: () => ['pub.ext'], activateByEvent: async e => { V.events.push(e); }});
const get = id => s.instantiation.invokeFunction(a => a.get(id));
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

(HAVE_VENDOR ? describe : describe.skip)('shared services', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brsv-'));
    bundle = path.join(tmp, 'services.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const v = (p: string) => JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs', p));
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/services.ts'))};
export {IFileService} from ${v('platform/files/common/files.js')};
export {IUriIdentityService} from ${v('platform/uriIdentity/common/uriIdentity.js')};
export {ICommandService} from ${v('platform/commands/common/commands.js')};
export {ITelemetryService} from ${v('platform/telemetry/common/telemetry.js')};
export {ILogService} from ${v('platform/log/common/log.js')};
export {IProductService} from ${v('platform/product/common/productService.js')};
export {IStorageService} from ${v('platform/storage/common/storage.js')};
export {IExtensionStorageService} from ${v('platform/extensionManagement/common/extensionStorage.js')};
export {IExtensionService} from ${v('workbench/services/extensions/common/extensions.js')};
export {URI} from ${v('base/common/uri.js')};
export {VSBuffer} from ${v('base/common/buffer.js')};
export {MainThreadWindow} from ${v('workbench/api/browser/mainThreadWindow.js')};
export {MainThreadSecretState} from ${v('workbench/api/browser/mainThreadSecretState.js')};
export {remember} from ${JSON.stringify(path.join(ROOT, 'src/sidecar/uris.ts'))};
export {MainThreadStorage} from ${v('workbench/api/browser/mainThreadStorage.js')};
export const events = [];
`);
    loadEsbuild().buildSync({
      entryPoints: [entry],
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

  test('every registered service resolves', () => {
    const out = run(`const ids = ['IFileService', 'IUriIdentityService', 'ICommandService', 'ITelemetryService', 'ILogService', 'IProductService', 'IStorageService', 'IExtensionStorageService', 'IExtensionService'];
console.log(JSON.stringify(ids.map(n => get(V[n]) !== undefined)));`);
    expect(out).toEqual(Array(9).fill(true));
  });

  test('FileService writes and reads a temp file through the disk provider', () => {
    const file = path.join(tmp, 'rw.txt');
    const out = run(`const f = get(V.IFileService);
const uri = V.URI.file(${JSON.stringify(file)});
await f.writeFile(uri, V.VSBuffer.fromString('hello'));
console.log(JSON.stringify((await f.readFile(uri)).value.toString()));`);
    expect(out).toBe('hello');
    expect(fs.readFileSync(file, 'utf8')).toBe('hello');
  });

  test('a command for an unknown id activates by event through the extension adapter', () => {
    const out = run(`const c = get(V.ICommandService);
await c.executeCommand('no.such.command').catch(() => {});
console.log(JSON.stringify(V.events));`);
    expect(out).toContain('onCommand:no.such.command');
  });

  test('createInstance(MainThreadStorage) works on the shared instantiation', () => {
    const out = run(`await s.storage.initialize();
const main = s.instantiation.createInstance(V.MainThreadStorage, {getProxy: () => ({$acceptValue() {}})});
await main.$setValue(true, 'pub.ext', {a: 1});
const value = await main.$initializeExtensionStorage(true, 'pub.ext');
await s.storage.close();
console.log(JSON.stringify(value));`);
    expect(JSON.parse(out)).toEqual({a: 1});
  });

  const window = `const proxy = {$onDidChangeWindowFocus() {}, $onDidChangeWindowActive() {}, $onDidChangeActiveNativeWindowHandle() {}};
const main = s.instantiation.createInstance(V.MainThreadWindow, {getProxy: () => proxy});`;
  const secrets = `const changes = [];
const main = s.instantiation.createInstance(V.MainThreadSecretState, {getProxy: () => ({$onDidChangePassword: e => changes.push(e)})});`;

  test('openUri keeps the extension string, and encodes a changed uri', () => {
    const out = run(`${window}
const u = V.URI.parse('https://a.example/cb?code=a%26b');
await main.$openUri(u.toJSON(), 'https://a.example/cb?code=a%26b', {});
await main.$openUri(V.URI.parse('https://a.example/x y').toJSON(), undefined, {});
console.log(JSON.stringify(asked.map(a => a[1])));`);
    expect(out).toEqual(['https://a.example/cb?code=a%26b', 'https://a.example/x%20y']);
  });

  test('openUri answers false when the app cannot open the link', () => {
    const out = run(`${window}
answers.openExternal = new Error('no activity');
console.log(JSON.stringify(await main.$openUri(V.URI.parse('https://a.example').toJSON(), undefined, {})));`);
    expect(out).toBe(false);
  });

  test('initial state is focused and active; asExternalUri returns the uri and remembers a brcode callback', () => {
    const out = run(`${window}
const uri = {scheme: 'brcode', authority: 'pub.ext', path: '/cb', query: '', fragment: ''};
console.log(JSON.stringify([await main.$getInitialState(), (await main.$asExternalUri(uri, {})).authority]));`);
    expect(out).toEqual([{isFocused: true, isActive: true}, 'pub.ext']);
  });

  test('a set asks the app with plain fields and fires the change event', () => {
    const out = run(`${secrets}
await main.$setPassword('pub.ext', 'token', 'v');
await main.$deletePassword('pub.ext', 'token');
console.log(JSON.stringify([asked, changes]));`);
    expect(out).toEqual([
      [['secretSet', {extensionId: 'pub.ext', key: 'token', value: 'v'}], ['secretDelete', {extensionId: 'pub.ext', key: 'token'}]],
      [{extensionId: 'pub.ext', key: 'token'}, {extensionId: 'pub.ext', key: 'token'}],
    ]);
  });

  test('a get for an unset key returns undefined and a set value comes back', () => {
    const out = run(`${secrets}
const first = await main.$getPassword('pub.ext', 'k');
answers.secretGet = 'v';
console.log(JSON.stringify([first ?? null, await main.$getPassword('pub.ext', 'k')]));`);
    expect(out).toEqual([null, 'v']);
  });

  test('getKeys lists the keys of one extension', () => {
    const out = run(`${secrets}
answers.secretKeys = ['a', 'b'];
console.log(JSON.stringify([await main.$getKeys('pub.ext'), await main.$getKeys('other.ext')]));`);
    expect(out).toEqual([['a', 'b'], []]);
  });

  test('getKeys calls of different extensions at once share one round of asks', () => {
    const out = run(`${secrets}
answers.secretKeys = ['a'];
await Promise.all([main.$getKeys('pub.ext'), main.$getKeys('a.ext'), main.$getKeys('b.ext')]);
console.log(JSON.stringify(asked.filter(a => a[0] === 'secretKeys').length));`);
    expect(out).toBe(1);
  });

  test('an app error rejects the call and fires no event', () => {
    const out = run(`${secrets}
answers.secretSet = new Error('SecretFailed');
const err = await main.$setPassword('pub.ext', 'k', 'v').catch(e => e.message);
console.log(JSON.stringify([err, changes]));`);
    expect(out).toEqual(['SecretFailed', []]);
  });
});
