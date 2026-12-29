/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// U10: the brcode-webview-fixture extension on the real vendor extension host. Skips like
// handshake.test.ts when the vendor EH bundle is absent. The last test needs no host.

import {execFileSync, spawn, type ChildProcess} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

// The vendor TS does not load under the RN Jest preset; webviews.ts is only required for its shape.
jest.mock('../../../vendor/vscode/src/vs/base/common/cancellation', () => ({CancellationToken: {None: {}}}));
jest.mock('../../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol', () => ({ExtHostContext: {}}));
jest.mock('../../../vendor/vscode/src/vs/workbench/services/extensions/common/proxyIdentifier', () => ({SerializableObjectWithBuffers: class {}}));

const ROOT = path.resolve(__dirname, '../../..');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));
const FIXTURE = path.join(ROOT, 'src/host/__tests__/fixtures/brcode-webview-fixture');

type Msg = {type: string; [key: string]: unknown};

(HAVE_VENDOR ? describe : describe.skip)('sidecar webviews', () => {
  let tmp = '';
  let child: ChildProcess;
  const msgs: Msg[] = [];
  let seq = 0;

  const send = (msg: object) => child.stdin!.write(JSON.stringify(msg) + '\n');
  const waitFor = async (pred: (m: Msg) => boolean, ms = 20000): Promise<Msg> => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const hit = msgs.find(pred);
      if (hit) {
        return hit;
      }
      await new Promise<void>(r => setTimeout(r, 25));
    }
    throw new Error(`timed out; got ${JSON.stringify(msgs.map(m => m.type))}`);
  };
  const rpc = async (name: string, args: object): Promise<Msg> => {
    const id = ++seq;
    send({type: 'rpc', id, name, args});
    return waitFor(m => (m.type === 'rpcResult' || m.type === 'rpcError') && m.id === id);
  };

  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brw-'));
    const dist = path.join(tmp, 'dist');
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-eh.js'), '--out', dist], {stdio: 'ignore'});
    const posixRoot = path.join(tmp, 'workspaces', 'abc123');
    const extensionsDir = path.join(tmp, 'extensions');
    fs.mkdirSync(posixRoot, {recursive: true});
    fs.cpSync(FIXTURE, path.join(extensionsDir, 'brcode.brcode-webview-fixture-0.0.1'), {recursive: true});
    child = spawn(process.execPath, [path.join(dist, 'sidecar.js')], {cwd: posixRoot, stdio: ['pipe', 'pipe', 'inherit']});
    let carry = '';
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (chunk: string) => {
      const lines = (carry + chunk).split('\n');
      carry = lines.pop() ?? '';
      for (const line of lines) {
        try {
          msgs.push(JSON.parse(line));
        } catch {
          // not a protocol line
        }
      }
    });
    send({type: 'start', posixRoot, extensionsDir, stateDir: path.join(tmp, 'eh'), trusted: true, disabledExtensionIds: []});
    await waitFor(m => m.type === 'activated' && m.id === 'brcode.brcode-webview-fixture');
  }, 180000);

  afterAll(() => {
    child?.kill();
    fs.rmSync(tmp, {recursive: true, force: true});
  });

  test('a registered view provider resolves to the html and options the extension set', async () => {
    const reg = await waitFor(m => m.type === 'webviewViewProvider' && m.viewType === 'fixture.view');
    expect(reg.extensionId).toBe('brcode.brcode-webview-fixture');
    expect(await rpc('resolveWebviewView', {viewType: 'fixture.view', handle: 'v1'})).toMatchObject({type: 'rpcResult', result: null});
    expect((await waitFor(m => m.type === 'webviewHtml' && m.handle === 'v1')).html).toBe('<h1>fixture view</h1>');
    expect((await waitFor(m => m.type === 'webviewOptions' && m.handle === 'v1')).options).toMatchObject({enableScripts: true});
    expect((await waitFor(m => m.type === 'webviewMessage' && m.handle === 'v1')).message).toBe('{"hello":"view"}');
  }, 30000);

  test('a host message reaches onDidReceiveMessage and the extension reply reaches the host', async () => {
    expect(await rpc('postMessageToWebview', {handle: 'v1', message: {n: 1}})).toMatchObject({type: 'rpcResult', result: null});
    const reply = await waitFor(m => m.type === 'webviewMessage' && m.handle === 'v1' && String(m.message).includes('echo'));
    expect(JSON.parse(String(reply.message))).toEqual({echo: {n: 1}});
  }, 30000);

  test('bytes reach the extension as a typed array and come back to the page as one', async () => {
    const vm = require('vm');
    const {PARSE_WITH_BYTES, STRINGIFY_WITH_BYTES} = require('../../ui/webviewBytes') as Record<string, string>;
    const page = vm.createContext({atob, btoa});
    vm.runInContext('window = globalThis', page);
    const sent = vm.runInContext(`${STRINGIFY_WITH_BYTES}({bytes: new Uint8Array([0, 1, 254, 255])})`, page);
    expect(await rpc('postMessageToWebview', {handle: 'v1', message: JSON.parse(sent)})).toMatchObject({type: 'rpcResult'});
    const reply = await waitFor(m => m.type === 'webviewMessage' && String(m.message).includes('reversed'));
    page.json = reply.message;
    expect(vm.runInContext(`var r = ${PARSE_WITH_BYTES}(json); [r.type, r.reversed.constructor.name, Array.from(r.reversed).join()].join(' ')`, page)).toBe(
      'Uint8Array Uint8Array 255,254,1,0',
    );
  }, 30000);

  test('resolving an unknown view type answers an rpcError', async () => {
    const res = await rpc('resolveWebviewView', {viewType: 'nope.view', handle: 'v2'});
    expect(res.type).toBe('rpcError');
    expect(String(res.error)).toContain('nope.view');
  }, 30000);
});

test('disposeWebviewPanel tells the extension host', async () => {
  const {webviewRequest} = require('../webviews') as {webviewRequest: (rpc: never, name: string, args: {handle: string}) => Promise<null>};
  const disposed: string[] = [];
  const rpc = {
    getProxy: () => ({
      $onDidDisposeWebviewPanel: async (h: string) => {
        disposed.push(h);
      },
    }),
  };
  await webviewRequest(rpc as never, 'disposeWebviewPanel', {handle: 'p1'});
  expect(disposed).toEqual(['p1']);
});

test('view states and visibility reach the extension host in the vendor shape', async () => {
  const {webviewRequest} = require('../webviews') as {webviewRequest: (rpc: never, name: string, args: object) => Promise<null>};
  const calls: unknown[] = [];
  const rpc = {
    getProxy: () => ({
      $onDidChangeWebviewPanelViewStates: (s: unknown) => calls.push(s),
      $onDidChangeWebviewViewVisibility: (...a: unknown[]) => calls.push(a),
    }),
  };
  await webviewRequest(rpc as never, 'webviewPanelViewStates', {states: {p1: {active: true, visible: true}}});
  await webviewRequest(rpc as never, 'webviewViewVisibility', {handle: 'v1', visible: false});
  expect(calls).toEqual([{p1: {active: true, visible: true, position: 0}}, ['v1', false]]);
});

test('panel calls emit events and an unknown webview sub-call logs once and returns undefined', () => {
  // require, not import: tsc excludes src/sidecar/*.ts, which pull in vendor sources.
  type Handlers = Record<string, (...args: any[]) => unknown>;
  const {webviewHandlers} = require('../webviews') as {webviewHandlers: (emit: (msg: Msg) => void) => Handlers};
  const {createActors} = require('../mainThread') as {
    createActors: (ctx: {log: (t: string) => void; onActivated: () => void; commands: Set<string>; inventory: Map<string, unknown>; extra?: Handlers}) => (sid: string) => Handlers;
  };
  const emit = jest.fn();
  const log = jest.fn();
  const actor = createActors({log, onActivated: () => {}, commands: new Set(), inventory: new Map(), extra: webviewHandlers(emit)});
  const panels = actor('MainThreadWebviewPanels') ;
  panels.$createWebviewPanel({id: {value: 'a.b'}}, 'p1', 'my.panel', {title: 'T', webviewOptions: {}, panelOptions: {}}, {viewColumn: 1});
  panels.$setTitle('p1', 'T2');
  panels.$disposeWebview('p1');
  expect(emit.mock.calls.map(c => [c[0].type, c[0].handle])).toEqual([
    ['webviewPanelCreate', 'p1'],
    ['webviewPanelTitle', 'p1'],
    ['webviewPanelDispose', 'p1'],
  ]);
  expect(emit.mock.calls[0][0]).toMatchObject({viewType: 'my.panel', extensionId: 'a.b', title: 'T'});
  const webviews = actor('MainThreadWebviews') ;
  expect(webviews.$unknownCall('h')).toBeUndefined();
  expect(webviews.$unknownCall('h')).toBeUndefined();
  expect(log.mock.calls).toEqual([['MainThreadWebviews.$unknownCall not supported in BRcode (fallback: undefined)']]);
});
