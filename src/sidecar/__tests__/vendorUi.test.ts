/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Vendor MainThreadCommands, MainThreadMessageService, MainThreadProgress and MainThreadClipboard on the shared
// services, with a fake app behind `ask`. Bundled like services.test.ts.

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
  console.log('vendorUi tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

let tmp = '';
let bundle = '';

/** `answer(name, args)` is the fake app; every request is pushed to `asked`. */
function run(answer: string, body: string): any {
  const code = `import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const asked = [];
const ask = async (name, args) => { asked.push([name, args]); return (${answer})(name, args); };
const proxy = {$executeContributedCommand: async (id, ...a) => ['ran', id, ...a], $acceptProgressCanceled() {}};
const s = V.createServices({stateDir: ${JSON.stringify(tmp)}, posixRoot: '/w/ws', ask, log: () => {}, activateByEvent: async () => {}});
const ctx = {getProxy: () => proxy};
const make = C => s.instantiation.createInstance(C, ctx);
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

(HAVE_VENDOR ? describe : describe.skip)('vendor commands, messages and progress', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brui-'));
    bundle = path.join(tmp, 'ui.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const v = (p: string) => JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs', p));
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/services.ts'))};
export {ModalSourceMessages} from ${JSON.stringify(path.join(ROOT, 'src/sidecar/hostServices.ts'))};
export {ICommandService} from ${v('platform/commands/common/commands.js')};
export {MainThreadCommands} from ${v('workbench/api/browser/mainThreadCommands.js')};
export {MainThreadMessageService} from ${v('workbench/api/browser/mainThreadMessageService.js')};
export {MainThreadProgress} from ${v('workbench/api/browser/mainThreadProgress.js')};
export {MainThreadClipboard} from ${v('workbench/api/browser/mainThreadClipboard.js')};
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

  test('a registered command runs through the extension host and is listed', () => {
    const out = run('() => null', `const c = make(V.MainThreadCommands);
c.$registerCommand('x.hello');
const result = await s.instantiation.invokeFunction(a => a.get(V.ICommandService)).executeCommand('x.hello', 1);
const listed = (await c.$getCommands()).some(x => x === 'x.hello');
c.$unregisterCommand('x.hello');
const gone = !(await c.$getCommands()).some(x => x === 'x.hello');
console.log(JSON.stringify({result, listed, gone}));`);
    expect(out).toEqual({result: ['ran', 'x.hello', 1], listed: true, gone: true});
  });

  test('a message with buttons asks the app and answers the chosen handle', () => {
    const out = run('() => 3', `const m = make(V.MainThreadMessageService);
const opts = {source: {identifier: {value: 'pub.ext'}, label: 'Ext'}};
const cmds = [{title: 'Retry', isCloseAffordance: false, handle: 3}];
const handle = await m.$showMessage(2, 'hi', opts, cmds);
console.log(JSON.stringify({handle, asked}));`);
    expect(out.handle).toBe(3);
    expect(out.asked[0]).toEqual([
      'showMessage',
      {severity: 2, message: 'hi', extensionId: 'pub.ext', extensionName: 'Ext', items: [{title: 'Retry', handle: 3}]},
    ]);
  });

  test('a message without buttons answers undefined at once', () => {
    const out = run('() => new Promise(() => {})', `const m = make(V.MainThreadMessageService);
const handle = (await m.$showMessage(3, 'hi', {}, [])) ?? null;
console.log(JSON.stringify({handle, name: asked[0][0]}));`);
    expect(out).toEqual({handle: null, name: 'showMessage'});
  });

  test('a modal message sends its buttons and answers the chosen handle', () => {
    const out = run('() => 7', `const m = make(V.MainThreadMessageService);
const handle = await m.$showMessage(1, 'sure?', {modal: true, detail: 'd'}, [{title: 'Yes', isCloseAffordance: false, handle: 7}]);
console.log(JSON.stringify({handle, args: asked[0][1]}));`);
    expect(out.handle).toBe(7);
    expect(out.args).toMatchObject({severity: 1, message: 'sure?', detail: 'd', items: [{title: 'Yes', handle: 7}]});
  });

  test('a prompt with a markdown detail sends its text', () => {
    const out = run('() => 7', `await s.dialog.prompt({type: 1, message: 'sure?', detail: {value: 'why'}, buttons: [{label: 'Yes', run: () => 7}]});
console.log(JSON.stringify(asked[0][1]));`);
    expect(out).toMatchObject({message: 'sure?', detail: 'why'});
  });

  test('a modal message carries its own extension, also when two overlap', () => {
    const out = run('() => 7', `const m = new V.ModalSourceMessages(make(V.MainThreadMessageService), s.dialog);
const from = (value, label) => ({modal: true, source: {identifier: {value}, label}});
const cmds = [{title: 'Yes', isCloseAffordance: false, handle: 7}];
await Promise.all([
  m.$showMessage(2, 'Trust this folder in Claude Code?', from('anthropic.claude-code', 'Claude Code'), cmds),
  m.$showMessage(2, 'other', from('pub.other', 'Other'), cmds),
  m.$showMessage(2, 'none', {modal: true}, cmds),
]);
console.log(JSON.stringify(asked.map(([, a]) => [a.message, a.extensionId, a.extensionName])));`);
    expect(out).toEqual([
      ['Trust this folder in Claude Code?', 'anthropic.claude-code', 'Claude Code'],
      ['other', 'pub.other', 'Other'],
      ['none', null, null],
    ]);
  });

  test('a failed ask answers undefined', () => {
    const out = run('() => { throw new Error("gone"); }', `const m = make(V.MainThreadMessageService);
const handle = (await m.$showMessage(3, 'hi', {}, [{title: 'A', isCloseAffordance: false, handle: 1}])) ?? null;
console.log(JSON.stringify({handle}));`);
    expect(out.handle).toBeNull();
  });

  test('progress start, report and end send progress requests', () => {
    const out = run('() => null', `const p = make(V.MainThreadProgress);
await p.$startProgress(7, {location: 15, title: 'Work'});
p.$progressReport(7, {message: 'half'});
p.$progressEnd(7);
await new Promise(r => setTimeout(r, 20));
console.log(JSON.stringify(asked.map(([n, a]) => [n, a.title, a.message, a.done])));`);
    expect(out.map((r: unknown[]) => r.map(x => x ?? null))).toEqual([
      ['progress', 'Work', null, null],
      ['progress', null, 'half', null],
      ['progress', null, null, true],
    ]);
  });

  test('clipboard read and write ask the app; a bad answer reads as empty', () => {
    const out = run('(name) => name === "clipboardRead" ? 5 : null', `const c = make(V.MainThreadClipboard);
await c.$writeText('copy me');
const text = await c.$readText();
console.log(JSON.stringify({text, asked}));`);
    expect(out.text).toBe('');
    expect(out.asked).toEqual([['clipboardWrite', 'copy me'], ['clipboardRead', null]]);
  });

  test('clipboard read answers the text the app returns', () => {
    const out = run('() => "from app"', `const text = await make(V.MainThreadClipboard).$readText();
console.log(JSON.stringify({text}));`);
    expect(out.text).toBe('from app');
  });
});
