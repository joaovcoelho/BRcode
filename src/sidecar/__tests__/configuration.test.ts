/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Vendor MainThreadConfiguration over the sidecar settings files. Bundled with the vendor esbuild
// and run in plain Node (see services.test.ts). Skips when the vendor submodule is absent.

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
  console.log('configuration tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

let tmp = '';
let bundle = '';
let workspace = '';

/** Runs `body` with `main` (the vendor class) and `calls` (what the ExtHost proxy received). */
function run(body: string): any {
  const code = `import * as fs from 'fs';
import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const dir = ${JSON.stringify(tmp)};
V.updateExtensionSettings({remove: [], add: [{identifier: {value: 'pub.ext'}, contributes: {configuration: {properties: {
  'ext.window': {type: 'string', default: 'x'},
  'ext.app': {type: 'string', default: 'x', scope: 'application'},
}}}}]});
const s = V.createServices({stateDir: dir, posixRoot: ${JSON.stringify(workspace)}, ask: async () => null, log: () => {}});
await s.configuration.initialize();
const calls = [];
const proxy = {$initializeConfiguration: () => calls.push('init'), $acceptConfigurationChanged: (data, change) => calls.push(change.keys)};
const main = s.instantiation.createInstance(V.MainThreadConfiguration, {getProxy: () => proxy});
${body}
process.exit(0); // the file watchers keep the process alive
`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

(HAVE_VENDOR ? describe : describe.skip)('configuration write-back', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brcf-'));
    workspace = path.join(tmp, 'ws');
    bundle = path.join(tmp, 'configuration.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const v = (p: string) => JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs', p));
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/services.ts'))};
export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/configuration.ts'))};
export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/hostServices.ts'))};
export {Registry} from ${v('platform/registry/common/platform.js')};
export {Extensions} from ${v('platform/configuration/common/configurationRegistry.js')};
export {IFileService} from ${v('platform/files/common/files.js')};
export {VSBuffer} from ${v('base/common/buffer.js')};
export {URI} from ${v('base/common/uri.js')};
export {MainThreadConfiguration} from ${v('workbench/api/browser/mainThreadConfiguration.js')};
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

  test('a user setting update writes settings.json and sends the change to the host', () => {
    const calls = run(`await main.$updateConfigurationOption(2, 'ext.window', 'y', undefined, undefined);
console.log(JSON.stringify(calls));`);
    expect(calls[0]).toBe('init');
    expect(calls.slice(1).flat()).toContain('ext.window');
    expect(JSON.parse(fs.readFileSync(path.join(tmp, 'User', 'settings.json'), 'utf8'))).toEqual({'ext.window': 'y'});
  });

  test('a workspace write lands in .vscode/settings.json', () => {
    run(`await main.$updateConfigurationOption(5, 'ext.window', 'w', undefined, undefined);
console.log('null');`);
    expect(JSON.parse(fs.readFileSync(path.join(workspace, '.vscode', 'settings.json'), 'utf8'))).toEqual({'ext.window': 'w'});
  });

  test('a workspace write of an application-scoped setting is rejected', () => {
    const message = run(`const message = await main.$updateConfigurationOption(5, 'ext.app', 'w', undefined, undefined).then(() => 'accepted', e => e.message);
console.log(JSON.stringify(message));`);
    expect(message).toContain('can be written only into User settings');
    expect(JSON.parse(fs.readFileSync(path.join(workspace, '.vscode', 'settings.json'), 'utf8'))).not.toHaveProperty('ext.app');
  });

  test('an unregistered key is rejected by the vendor ConfigurationEditing', () => {
    const message = run(`const message = await main.$updateConfigurationOption(2, 'ext.nope', 'v', undefined, undefined).then(() => 'accepted', e => e.message);
console.log(JSON.stringify(message));`);
    expect(message).toContain('is not a registered configuration');
  });

  test('a second reference shares one model, the last dispose frees it, and a save without a model writes nothing', () => {
    const out = run(`const file = V.URI.file(${JSON.stringify(path.join(tmp, 'refs.json'))});
const files = s.instantiation.invokeFunction(a => a.get(V.IFileService));
await files.writeFile(file, V.VSBuffer.fromString('{}'));
let disposed = 0;
const store = new V.SettingsTextFiles(files, content => ({getValue: () => content, dispose() { disposed++; }}));
const a = await store.createModelReference(file);
const b = await store.createModelReference(file);
const shared = a.object.textEditorModel === b.object.textEditorModel;
a.dispose(); a.dispose();
const afterFirst = disposed;
b.dispose();
await store.save(file);
console.log(JSON.stringify([shared, afterFirst, disposed]));`);
    expect(out).toEqual([true, 0, 1]);
  });

  test('a manifest whose configuration is removed leaves the registry', () => {
    const out = run(`const ext = {identifier: {value: 'gone.ext'}, contributes: {configuration: {properties: {'gone.key': {type: 'string'}}}}};
V.updateExtensionSettings({remove: [], add: [ext]});
const added = 'gone.key' in V.Registry.as(V.Extensions.Configuration).getConfigurationProperties();
V.updateExtensionSettings({remove: [ext], add: []});
console.log(JSON.stringify([added, 'gone.key' in V.Registry.as(V.Extensions.Configuration).getConfigurationProperties()]));`);
    expect(out).toEqual([true, false]);
  });
});
