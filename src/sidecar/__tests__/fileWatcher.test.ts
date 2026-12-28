/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Recursive file watching through the patched vendor Node.js watcher. Bundled with the vendor
// esbuild plus the vendor patch plugin and run in plain Node (see services.test.ts). Skips when the
// vendor submodule is absent, fails with BRCODE_REQUIRE_EH=1.

import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {pathToFileURL} from 'url';

const ROOT = path.resolve(__dirname, '../../..');
const {loadEsbuild} = require('../../../scripts/eh-deps.js');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));
const {applyPatch, vendorPatchPlugin} = require('../../../scripts/vendor-patches.js');

if (!HAVE_VENDOR && process.env.BRCODE_REQUIRE_EH === '1') {
  throw new Error('BRCODE_REQUIRE_EH=1 but vendor/vscode is absent (run git submodule update --init)');
}
if (!HAVE_VENDOR) {
  console.log('fileWatcher tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

const options = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'silent',
  tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
};

let tmp = '';
let bundle = '';

function run(body: string): any {
  const code = `import * as fs from 'fs';
import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const wait = async (until) => { for (let i = 0; i < 80 && !until(); i++) { await new Promise(r => setTimeout(r, 100)); } };
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 30000}));
}

(HAVE_VENDOR ? describe : describe.skip)('recursive file watching', () => {
  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brfw-'));
    bundle = path.join(tmp, 'watch.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const v = (p: string) => JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs', p));
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/services.ts'))};
export {watchWorkspaceFolder} from ${JSON.stringify(path.join(ROOT, 'src/sidecar/fileWatcher.ts'))};
export {MainThreadFileSystemEventService} from ${v('workbench/api/browser/mainThreadFileSystemEventService.js')};
export {IFileService} from ${v('platform/files/common/files.js')};
export {URI} from ${v('base/common/uri.js')};
`);
    await loadEsbuild().build({
      ...options,
      entryPoints: [entry],
      outfile: bundle,
      plugins: [vendorPatchPlugin(path.join(ROOT, 'vendor/vscode'))],
    });
  });

  afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

  const services = (root: string) => `const s = V.createServices({stateDir: ${JSON.stringify(tmp)}, posixRoot: ${JSON.stringify(root)}, ask: async () => null, log: () => {}});
const files = s.instantiation.invokeFunction(a => a.get(V.IFileService));`;

  test('a recursive watch reports create, change and delete of a nested file', () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'rec-')));
    const file = path.join(dir, 'a/b/c.txt');
    const out = run(`${services(dir)}
const seen = {created: [], changed: [], deleted: []};
const svc = s.instantiation.createInstance(V.MainThreadFileSystemEventService, {getProxy: () => ({$onFileEvent: e => { for (const k in seen) { seen[k].push(...e[k].map(u => u.path)); } }, $onDidRunFileOperation() {}})});
await svc.$watch('pub.ext', 1, V.URI.file(${JSON.stringify(dir)}).toJSON(), {recursive: true, excludes: []}, false);
await new Promise(r => setTimeout(r, 500));
fs.mkdirSync(${JSON.stringify(path.dirname(file))}, {recursive: true});
fs.writeFileSync(${JSON.stringify(file)}, 'x');
await wait(() => seen.created.includes(${JSON.stringify(file)}));
fs.appendFileSync(${JSON.stringify(file)}, 'y');
await wait(() => seen.changed.includes(${JSON.stringify(file)}));
fs.rmSync(${JSON.stringify(file)});
await wait(() => seen.deleted.includes(${JSON.stringify(file)}));
console.log(JSON.stringify(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.includes(${JSON.stringify(file)})]))));
process.exit(0);`);
    expect(out).toEqual({created: true, changed: true, deleted: true});
  });

  test('the workspace folder watch delivers events for files nobody watches by themselves', () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'ws-')));
    const file = path.join(dir, 'src/x.ts');
    const out = run(`${services(dir)}
const paths = [];
files.onDidFilesChange(e => paths.push(...e.rawAdded.map(u => u.path)));
V.watchWorkspaceFolder(s.instantiation, V.URI.file(${JSON.stringify(dir)}), () => {});
await new Promise(r => setTimeout(r, 500));
fs.mkdirSync(${JSON.stringify(path.dirname(file))}, {recursive: true});
fs.writeFileSync(${JSON.stringify(file)}, 'x');
await wait(() => paths.includes(${JSON.stringify(file)}));
console.log(JSON.stringify(paths.includes(${JSON.stringify(file)})));
process.exit(0);`);
    expect(out).toBe(true);
  });

  test('a burst of changes in the folder is one signal, after it ends', () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(tmp, 'quiet-')));
    const out = run(`${services(dir)}
let signals = 0;
V.watchWorkspaceFolder(s.instantiation, V.URI.file(${JSON.stringify(dir)}), () => {}, () => signals++);
await new Promise(r => setTimeout(r, 500));
for (let i = 0; i < 5; i++) {
  fs.writeFileSync(${JSON.stringify(dir)} + '/f' + i, 'x');
  await new Promise(r => setTimeout(r, 300));
}
const during = signals;
await wait(() => signals > 0);
await new Promise(r => setTimeout(r, 2000));
console.log(JSON.stringify([during, signals]));
process.exit(0);`);
    expect(out).toEqual([0, 1]);
  });

  describe('patch guard', () => {
    const patch = (name: string) => path.join(tmp, name);

    beforeAll(() => {
      fs.writeFileSync(patch('t.patch'), '--- a/src/f.ts\n+++ b/src/f.ts\n@@ -1 +1 @@\n-const a = 1;\n+const a = 2;\n');
    });

    test('a patch that matches is applied to the source text', () => {
      expect(applyPatch('const a = 1;\n', 'src/f.ts', patch('t.patch'))).toBe('const a = 2;\n');
    });

    test('a patch that no longer matches fails with a clear message', () => {
      expect(() => applyPatch('const a = 9;\n', 'src/f.ts', patch('t.patch'))).toThrow(/t\.patch no longer applies to src\/f\.ts/);
    });

    test('the esbuild plugin fails the build when the vendor file changed', async () => {
      const vendor = fs.mkdtempSync(path.join(tmp, 'vendor-'));
      const patches = fs.mkdtempSync(path.join(tmp, 'patches-'));
      fs.mkdirSync(path.join(vendor, 'src'));
      fs.writeFileSync(path.join(vendor, 'src/f.ts'), 'export const a = 9;\n');
      fs.copyFileSync(patch('t.patch'), path.join(patches, 't.patch'));
      await expect(loadEsbuild().build({
        ...options,
        entryPoints: [path.join(vendor, 'src/f.ts')],
        write: false,
        plugins: [vendorPatchPlugin(vendor, patches)],
      })).rejects.toThrow(/no longer applies/);
    });
  });
});
