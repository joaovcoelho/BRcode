/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Vendor MainThreadFileSystem on the shared FileService, bundled with the vendor esbuild and run in
// plain Node (see services.test.ts). Skips when the vendor submodule is absent.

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
  console.log('fileSystem tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

let tmp = '';
let bundle = '';

function run(body: string): any {
  const code = `import * as fs from 'fs';
import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const s = V.createServices({stateDir: ${JSON.stringify(tmp)}, posixRoot: '/w/ws', ask: async () => null, log: () => {}});
const proxy = {$acceptProviderInfos() {}, $stat: async () => ({type: 1, ctime: 0, mtime: 0, size: 2}), $readFile: async () => V.VSBuffer.fromString('hi')};
const main = s.instantiation.createInstance(V.HostSchemeGuardFileSystem, {getProxy: () => proxy});
const files = s.instantiation.invokeFunction(a => a.get(V.IFileService));
const FILE_READ_WRITE = 2;
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

(HAVE_VENDOR ? describe : describe.skip)('vendor MainThreadFileSystem', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brfs-'));
    bundle = path.join(tmp, 'fs.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const v = (p: string) => JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs', p));
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/services.ts'))};
export {MainThreadFileSystemEventService} from ${v('workbench/api/browser/mainThreadFileSystemEventService.js')};
export {HostSchemeGuardFileSystem} from ${JSON.stringify(path.join(ROOT, 'src/sidecar/fileSystem.ts'))};
export {IFileService} from ${v('platform/files/common/files.js')};
export {URI} from ${v('base/common/uri.js')};
export {VSBuffer} from ${v('base/common/buffer.js')};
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

  test('stat and readFile on a registered scheme reach the extension provider', () => {
    const out = run(`await main.$registerFileSystemProvider(1, 'memfs', FILE_READ_WRITE);
const uri = V.URI.parse('memfs:/a.txt');
const stat = await files.stat(uri);
const content = (await files.readFile(uri)).value.toString();
console.log(JSON.stringify({size: stat.size, content}));`);
    expect(out).toEqual({size: 2, content: 'hi'});
  });

  test.each(['file', 'brcode-saf', 'content', 'untitled', 'vscode-remote', 'vscode-userdata', 'vscode-file', 'memfs'])('registering %s is refused when it is host-owned or taken', scheme => {
    const refusedTwice = scheme === 'memfs';
    const out = run(`const reg = () => main.$registerFileSystemProvider(2, ${JSON.stringify(scheme)}, FILE_READ_WRITE).then(() => 'ok', e => e.message);
${refusedTwice ? 'await reg();' : ''}
console.log(JSON.stringify(await reg()));`);
    expect(out).not.toBe('ok');
  });

  test('a vscode- scheme that is not host-owned can be registered', () => {
    const out = run(`console.log(JSON.stringify(await main.$registerFileSystemProvider(3, 'vscode-vfs', FILE_READ_WRITE).then(() => 'ok', e => e.message)));`);
    expect(out).toBe('ok');
  });

  test('the vendor file event service resolves its services and sends a watched file change to the host', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'watch-'));
    const out = run(`const events = [];
const events_ = s.instantiation.createInstance(V.MainThreadFileSystemEventService, {getProxy: () => ({$onFileEvent: e => events.push(e), $onDidRunFileOperation() {}})});
await events_.$watch('pub.ext', 1, V.URI.file(${JSON.stringify(dir)}).toJSON(), {recursive: false, excludes: []}, false);
await new Promise(r => setTimeout(r, 500));
fs.writeFileSync(${JSON.stringify(path.join(dir, 'a.txt'))}, 'x');
for (let i = 0; i < 60 && !events.length; i++) { await new Promise(r => setTimeout(r, 100)); }
events_.dispose();
console.log(JSON.stringify(events.length > 0));
process.exit(0);`);
    expect(out).toBe(true);
  });
});
