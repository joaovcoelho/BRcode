/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// The shared vendor InstantiationService. Bundled with the vendor esbuild and run in plain Node
// (see state.test.ts). Skips when the vendor build deps are absent, fails with BRCODE_REQUIRE_EH=1.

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
  console.log(`services tests skipped: ${ESBUILD} is absent (run vendor npm ci)`);
}

let tmp = '';
let bundle = '';

/** Bundles a tiny entry that re-exports services.ts and the vendor ids, then runs `body` in Node. */
function run(body: string): any {
  const code = `import * as fs from 'fs';
import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const dir = ${JSON.stringify(tmp)};
const s = V.createServices({stateDir: dir, posixRoot: '/w/ws', ask: async () => null, log: () => {}, activateByEvent: async e => { V.events.push(e); }});
const get = id => s.instantiation.invokeFunction(a => a.get(id));
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

(HAVE_ESBUILD ? describe : describe.skip)('shared services', () => {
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
export {MainThreadStorage} from ${v('workbench/api/browser/mainThreadStorage.js')};
export const events = [];
`);
    require(ESBUILD).buildSync({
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
});
