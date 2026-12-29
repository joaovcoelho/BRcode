/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// The terminalEnv handler feeds the vendor MergedEnvironmentVariableCollection. Bundled with the
// vendor esbuild and run in plain Node (see state.test.ts). Skips when the vendor submodule is absent.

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
  console.log('terminal env tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

let tmp = '';
let bundle = '';

function run(body: string): any {
  const code = `import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const set = V.terminalEnvHandlers()['MainThreadTerminalService.$setEnvironmentVariableCollection'];
const mutator = (variable, value, type) => [variable, {variable, value, type}];
const merged = base => V.applyTerminalEnv(base, undefined);
const direct = async base => { const env = {...base}; await new V.MergedEnvironmentVariableCollection(V.terminalEnvCollections).applyToProcessEnvironment(env, undefined); return env; };
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

(HAVE_VENDOR ? describe : describe.skip)('terminal environment collections', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brte-'));
    bundle = path.join(tmp, 'terminalEnv.mjs');
    const entry = path.join(tmp, 'entry.ts');
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/terminalEnv.ts'))};
export {MergedEnvironmentVariableCollection} from ${JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs/platform/terminal/common/environmentVariableCollection.ts'))};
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

  test('stored collections merge through the vendor class; clearing an extension drops its mutators', () => {
    const out = run(`set('a.one', false, [mutator('X', '1', 1), mutator('PATH', ':a', 2)], []);
set('b.two', false, [mutator('PATH', 'b:', 3)], []);
const both = await merged({PATH: '/bin'});
V.clearTerminalEnv('a.one');
set('b.two', false, undefined, []);
console.log(JSON.stringify({both, none: await merged({PATH: '/bin'})}));`);
    expect(out.both).toEqual({PATH: 'b:/bin:a', X: '1'});
    expect(out.none).toEqual({PATH: '/bin'});
  });

  test('Replace, Append and Prepend on PATH and FOO match the vendor class; the base env is not mutated', () => {
    const out = run(`set('a.one', false, [mutator('PATH', ':a', 2), mutator('FOO', 'a', 3)], []);
set('b.two', false, [mutator('PATH', 'b:', 3), mutator('FOO', 'x', 1)], []);
const base = {PATH: '/bin', FOO: 'f'};
const got = await merged(base);
console.log(JSON.stringify({got, same: await direct(base), base}));`);
    expect(out.got).toEqual(out.same);
    expect(out.got).toEqual({PATH: 'b:/bin:a', FOO: 'ax'});
    expect(out.base).toEqual({PATH: '/bin', FOO: 'f'});
  });
});
