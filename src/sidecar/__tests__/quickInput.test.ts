/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Vendor MainThreadQuickOpen on the shared services, with a fake app behind `ask` and the
// app's answers sent through `quickInputEvent` (QuickInputAdapter.dispatch). Bundled like
// vendorUi.test.ts. Skips when the vendor submodule is absent, fails with BRCODE_REQUIRE_EH=1.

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
  console.log('quickInput tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

let tmp = '';
let bundle = '';

/** `asked` holds every [name, args] sent to the app; `calls` holds every call the host proxy got. */
function run(body: string): any {
  const code = `import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const asked = [];
const calls = [];
const ask = async (name, args) => { asked.push([name, args]); return null; };
const proxy = new Proxy({}, {get: (_, name) => (...a) => { calls.push([name, ...a]); }});
const s = V.createServices({stateDir: ${JSON.stringify(tmp)}, posixRoot: '/w/ws', ask, log: () => {}, activateByEvent: async () => {}, extensionName: id => (id === 'pub.name' ? 'Pub Name' : undefined)});
const main = s.instantiation.createInstance(V.MainThreadQuickOpen, {getProxy: () => proxy});
const tick = () => new Promise(r => setTimeout(r, 10));
const last = () => asked[asked.length - 1][1];
${body}`;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000}));
}

(HAVE_VENDOR ? describe : describe.skip)('vendor MainThreadQuickOpen', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brqi-'));
    bundle = path.join(tmp, 'qi.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const v = (p: string) => JSON.stringify(path.join(ROOT, 'vendor/vscode/src/vs', p));
    fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(ROOT, 'src/sidecar/services.ts'))};
export {MainThreadQuickOpen} from ${v('workbench/api/browser/mainThreadQuickOpen.js')};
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

  test('$show of a showQuickPick resolves the picked item after $setItems', () => {
    const out = run(`const shown = main.$show(1, {title: '\\u0001ext:pub.name\\u0001Pick'}, {onCancellationRequested() {}});
await tick();
const before = asked.length;
await main.$setItems(1, [{handle: 4, label: 'A'}, {type: 'separator', label: 'Group'}, {handle: 5, label: 'B', description: 'd'}]);
await tick();
const state = last();
s.quickInput.dispatch(state.id, {event: 'selection', handles: [5]});
s.quickInput.dispatch(state.id, {event: 'accept'});
console.log(JSON.stringify({before, name: asked[0][0], state, result: await shown}));`);
    expect(out.before).toBe(0);
    expect(out.name).toBe('quickPick');
    expect(out.result).toBe(5);
    expect(out.state).toMatchObject({title: 'Pick', extensionId: 'pub.name', extensionName: 'Pub Name', canPickMany: false});
    expect(out.state.items.map((i: any) => i.separator ?? i.handle)).toEqual([4, true, 5]);
  });

  test('multi-select accept returns every selected handle', () => {
    const out = run(`const shown = main.$show(1, {canPickMany: true}, {onCancellationRequested() {}});
await main.$setItems(1, [{handle: 1, label: 'A'}, {handle: 2, label: 'B', picked: true}, {handle: 3, label: 'C'}]);
await tick();
const state = last();
s.quickInput.dispatch(state.id, {event: 'selection', handles: [2, 3]});
s.quickInput.dispatch(state.id, {event: 'accept'});
console.log(JSON.stringify({selected: state.selected, many: state.canPickMany, result: await shown}));`);
    expect(out).toEqual({selected: [2], many: true, result: [2, 3]});
  });

  test('a stateful quick pick sends one coalesced state with step, total and the Back button', () => {
    const out = run(`main.$createOrUpdate({id: 9, type: 'quickPick', title: 'T', step: 2, totalSteps: 3, buttons: [{handle: -1}], items: [{handle: 1, label: 'A'}]});
main.$createOrUpdate({id: 9, visible: true});
main.$createOrUpdate({id: 9, busy: true});
await tick();
console.log(JSON.stringify({count: asked.length, state: last()}));`);
    expect(out.count).toBe(1);
    expect(out.state).toMatchObject({step: 2, totalSteps: 3, buttons: [{handle: -1, tooltip: 'Back'}], busy: true});
  });

  test('a back event reaches the extension as the Back button', () => {
    const out = run(`await main.$createOrUpdate({id: 9, type: 'quickPick', buttons: [{handle: -1}], visible: true});
await tick();
s.quickInput.dispatch(last().id, {event: 'button', handle: -1});
console.log(JSON.stringify(calls.filter(c => c[0] === '$onDidTriggerButton')));`);
    expect(out).toEqual([['$onDidTriggerButton', 9, -1, null]].map(r => r.map(x => x ?? null)));
  });

  test('a validation message update reaches the app, and typing reaches the extension', () => {
    const out = run(`await main.$createOrUpdate({id: 3, type: 'inputBox', visible: true});
await tick();
s.quickInput.dispatch(last().id, {event: 'value', value: 'abc'});
await main.$createOrUpdate({id: 3, validationMessage: 'Bad name', severity: 3});
await tick();
console.log(JSON.stringify({value: calls.filter(c => c[0] === '$onDidChangeValue'), state: last()}));`);
    expect(out.value).toEqual([['$onDidChangeValue', 3, 'abc']]);
    expect(out.state).toMatchObject({validationMessage: 'Bad name', severity: 3});
    expect(out.state.value).toBeUndefined(); // no echo of what the user typed
  });

  test('$input validates while typing and blocks accept on an error', () => {
    const out = run(`const proxy2 = {$validateInput: async v => (v === 'bad' ? 'No' : undefined)};
const m2 = s.instantiation.createInstance(V.MainThreadQuickOpen, {getProxy: () => ({...proxy, $validateInput: proxy2.$validateInput})});
const shown = m2.$input({prompt: 'p', password: true}, true, {onCancellationRequested() {}});
await tick();
const id = last().id;
s.quickInput.dispatch(id, {event: 'value', value: 'bad'});
await tick();
const flagged = last().validationMessage;
s.quickInput.dispatch(id, {event: 'accept'});
await tick();
s.quickInput.dispatch(id, {event: 'value', value: 'good'});
await tick();
s.quickInput.dispatch(id, {event: 'accept'});
console.log(JSON.stringify({flagged, password: asked[0][1].password, result: await shown}));`);
    expect(out).toEqual({flagged: 'No', password: true, result: 'good'});
  });

  test('closeAll answers a waiting $show with undefined', () => {
    const out = run(`const shown = main.$show(1, {}, {onCancellationRequested() {}});
await main.$setItems(1, [{handle: 1, label: 'A'}]);
await tick();
s.quickInput.closeAll();
console.log(JSON.stringify({result: (await shown) ?? null, closed: asked.some(a => a[1].closed)}));`);
    expect(out).toEqual({result: null, closed: true});
  });

  const failing = (error: string) => `const log = [];
const s2 = V.createServices({stateDir: ${JSON.stringify(tmp)}, posixRoot: '/w/ws', ask, log: t => log.push(t), activateByEvent: async () => {}, extensionName: id => (id === 'pub.name' ? 'Pub Name' : undefined)});
const m2 = s2.instantiation.createInstance(V.MainThreadQuickOpen, {getProxy: () => ({...proxy, $validateInput: async () => { throw new Error(${JSON.stringify(error)}); }})});
const shown = m2.$input({title: '\\u0001ext:pub.name\\u0001T'}, true, {onCancellationRequested() {}});
await tick();
const id = last().id;
s2.quickInput.dispatch(id, {event: 'value', value: 'hunter2'});
await tick();
const state = last();
s2.quickInput.dispatch(id, {event: 'accept'});
console.log(JSON.stringify({result: await shown, message: state.validationMessage, severity: state.severity, enabled: state.enabled, leaked: JSON.stringify([asked, log]).includes('hunter2'), log}));`;

  test('a validateInput failure shows the extension name and the error, keeps OK enabled, and never the typed value', () => {
    const out = run(failing('bad hunter2 input'));
    expect(out.message).toBe('Pub Name: input check failed: bad ... input');
    expect(out).toMatchObject({severity: 3, enabled: true, result: 'hunter2', leaked: false});
    expect(new Set(out.log)).toEqual(new Set(['Pub Name: input check failed: bad ... input'])); // logged once per check
  });

  test('a validateInput failure that mentions a deprecation is dropped silently', () => {
    const out = run(failing('this API is Deprecated'));
    expect(out.message).toBeUndefined();
    expect(out.log).toEqual([]);
    expect(out.result).toBe('hunter2');
  });

  test('showing again after a hide is a new card with a new id, and ids come from the clock', () => {
    const out = run(`main.$createOrUpdate({id: 4, type: 'quickPick', visible: true});
await tick();
const first = last().id;
main.$createOrUpdate({id: 4, visible: false});
main.$createOrUpdate({id: 4, visible: true});
await tick();
console.log(JSON.stringify({first, second: last().id, closed: asked.some(a => a[1].closed && a[1].id === first)}));`);
    expect(out.second).toBeGreaterThan(out.first);
    expect(out.first).toBeGreaterThan(1.7e12);
    expect(out.closed).toBe(true);
  });

  test('while disabled every event but hide is dropped', () => {
    const out = run(`main.$createOrUpdate({id: 4, type: 'quickPick', enabled: false, items: [{handle: 1, label: 'A'}], visible: true});
await tick();
const id = last().id;
s.quickInput.dispatch(id, {event: 'selection', handles: [1]});
s.quickInput.dispatch(id, {event: 'accept'});
const before = calls.filter(c => c[0] === '$onDidAccept' || c[0] === '$onDidChangeSelection').length;
s.quickInput.dispatch(id, {event: 'hide'});
console.log(JSON.stringify({enabled: last().enabled, before, hid: calls.some(c => c[0] === '$onDidHide')}));`);
    expect(out).toEqual({enabled: false, before: 0, hid: true});
  });

  test('items that arrive after the picker was closed open nothing', () => {
    const out = run(`const shown = main.$show(1, {}, {onCancellationRequested() {}});
s.quickInput.closeAll();
await shown;
await main.$setItems(1, [{handle: 1, label: 'A'}]);
await tick();
console.log(JSON.stringify(asked.length));`);
    expect(out).toBe(0);
  });

  test('a password value never reaches the app, whichever update sets the password', () => {
    const out = run(`main.$createOrUpdate({id: 5, type: 'inputBox', value: 'secret'});
main.$createOrUpdate({id: 5, password: true});
main.$createOrUpdate({id: 5, visible: true});
main.$createOrUpdate({id: 6, type: 'inputBox', password: true, value: 'secret', visible: true});
await tick();
main.$createOrUpdate({id: 6, value: 'secret2', busy: true});
await tick();
console.log(JSON.stringify(asked));`);
    expect(JSON.stringify(out)).not.toContain('secret');
  });

  test('a single-select tap sets the active item for onDidAccept', () => {
    const out = run(`main.$createOrUpdate({id: 4, type: 'quickPick', items: [{handle: 7, label: 'A'}], visible: true});
await tick();
s.quickInput.dispatch(last().id, {event: 'selection', handles: [7]});
console.log(JSON.stringify(calls.filter(c => c[0] === '$onDidChangeActive')));`);
    expect(out).toEqual([['$onDidChangeActive', 4, [7]]]);
  });
});
