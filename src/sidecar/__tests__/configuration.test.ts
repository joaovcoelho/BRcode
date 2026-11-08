/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Vendor MainThreadConfiguration over the sidecar settings files. Bundled with the vendor esbuild
// and run in plain Node (see services.test.ts). Skips when the vendor build deps are absent.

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
  console.log(`configuration tests skipped: ${ESBUILD} is absent (run vendor npm ci)`);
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

(HAVE_ESBUILD ? describe : describe.skip)('configuration write-back', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brcf-'));
    workspace = path.join(tmp, 'ws');
    bundle = path.join(tmp, 'configuration.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const v = (p: string) => JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs', p));
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/services.ts'))};
export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/configuration.ts'))};
export {MainThreadConfiguration} from ${v('workbench/api/browser/mainThreadConfiguration.js')};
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
});
