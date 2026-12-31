/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// VS Code's built-in PDF preview on the real vendor extension host, in a folder that is not trusted. The page is
// played by the test. Skips like handshake.test.ts when the vendor checkout is absent.

import {execFileSync, spawn, type ChildProcess} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));

type Msg = {type: string; [key: string]: any};

(HAVE_VENDOR ? describe : describe.skip)('the built-in PDF preview', () => {
  let tmp = '';
  let dist = '';
  let pdf = '';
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
  const rpc = async (name: string, args: unknown): Promise<Msg> => {
    const id = ++seq;
    send({type: 'rpc', id, name, args});
    return waitFor(m => (m.type === 'rpcResult' || m.type === 'rpcError') && m.id === id);
  };
  const fromPage = (handle: string, message: object) => rpc('postMessageToWebview', {handle, message});
  const toPage = async (handle: string, type: string) =>
    JSON.parse((await waitFor(m => m.type === 'webviewMessage' && m.handle === handle && JSON.parse(m.message).type === type)).message);
  const open = (handle: string) => rpc('openCustomEditor', {viewType: 'vscode.pdfPreview', handle, path: pdf, title: 'doc.pdf'});

  beforeAll(async () => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brpdf-')));
    dist = path.join(tmp, 'dist');
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-eh.js'), '--out', dist], {stdio: 'ignore'});
    const posixRoot = path.join(tmp, 'workspaces', 'abc123');
    fs.mkdirSync(posixRoot, {recursive: true});
    pdf = path.join(posixRoot, 'my doc.pdf');
    fs.writeFileSync(pdf, '%PDF-1.4\n%%EOF\n');
    child = spawn(process.execPath, ['--require', path.join(dist, 'eh-preload.cjs'), path.join(dist, 'sidecar.js')], {cwd: posixRoot, stdio: ['pipe', 'pipe', 'inherit']});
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
    send({type: 'start', posixRoot, extensionsDir: path.join(tmp, 'extensions'), stateDir: path.join(tmp, 'eh'), trusted: false, disabledExtensionIds: []});
    await waitFor(m => m.type === 'initialized');
  }, 180000);

  afterAll(() => {
    child?.kill();
    fs.rmSync(tmp, {recursive: true, force: true});
  });

  test('nothing of it runs before the first PDF; its commands are listed', () => {
    expect(msgs.some(m => m.type === 'activated' && m.id === 'vscode.pdf-preview')).toBe(false);
    const ids = msgs.filter(m => m.type === 'commands').flatMap(m => m.items.map((c: Msg) => c.id));
    expect(ids).toEqual(expect.arrayContaining(['pdfPreview.find', 'pdfPreview.goToPage', 'pdfPreview.zoomIn', 'pdfPreview.zoomOut', 'pdfPreview.selectZoom']));
    expect(ids).not.toContain('pdfPreview.goToSection');
  });

  test('a PDF opens its page, in a folder that is not trusted, and gets the bytes of the file', async () => {
    expect(await open('custom-1')).toMatchObject({type: 'rpcResult'});
    const provider = await waitFor(m => m.type === 'webviewCustomEditorProvider');
    expect(provider).toMatchObject({extensionId: 'vscode.pdf-preview', location: path.join(dist, 'extensions', 'pdf-preview')});
    const html = (await waitFor(m => m.type === 'webviewHtml' && m.handle === 'custom-1')).html;
    expect(html).toContain('preview-out/index.js');
    // The app blanks remote addresses in a page's html; the preview's own files must stay.
    expect(require('../../host/webview').rewriteWebviewHtml(html)).toBe(html);
    const options = msgs.filter(m => m.type === 'webviewOptions' && m.handle === 'custom-1').at(-1)!.options;
    expect(options.enableScripts).toBe(true);
    expect(options.localResourceRoots.map((u: Msg) => u.path)).toEqual([path.join(dist, 'extensions', 'pdf-preview', 'preview-out')]);
    await fromPage('custom-1', {type: 'ready'});
    const load = await toPage('custom-1', 'load');
    expect(Buffer.from(load.data.data, 'base64').toString()).toBe(fs.readFileSync(pdf, 'utf8'));
  }, 30000);

  test('the page count reaches the status bar, and the commands reach the page', async () => {
    await fromPage('custom-1', {type: 'loaded', load: 1, pageCount: 3, outline: []});
    await waitFor(m => m.type === 'statusEntry' && m.entry.text === 'Page 1 of 3');
    for (const [command, type] of [['pdfPreview.goToPage', 'focusPage'], ['pdfPreview.zoomIn', 'zoom'], ['pdfPreview.find', 'find']]) {
      expect(await rpc('executeContributedCommand', command)).toMatchObject({type: 'rpcResult'});
      await toPage('custom-1', type);
    }
  }, 30000);

  test('the password box hides what is typed and names the extension', async () => {
    await fromPage('custom-1', {type: 'password', incorrect: false, load: 1});
    const box = await waitFor(m => m.type === 'hostRequest' && m.name === 'inputBox');
    expect(box.args).toMatchObject({password: true, prompt: 'Enter the password of my doc.pdf.', extensionName: 'PDF Preview'});
    send({type: 'hostResult', id: box.id, result: null});
    await rpc('quickInputEvent', {id: box.args.id, event: 'hide'});
    expect((await toPage('custom-1', 'message')).text).toBe('The PDF is protected with a password.');
  }, 30000);

  test('a broken file says why, and writes nothing', async () => {
    const before = fs.statSync(pdf).mtimeMs;
    msgs.splice(0, msgs.length, ...msgs.filter(m => m.type !== 'webviewMessage'));
    await fromPage('custom-1', {type: 'error'});
    expect((await toPage('custom-1', 'message')).text).toBe('The file is not a valid PDF document.');
    expect(fs.statSync(pdf).mtimeMs).toBe(before);
  }, 30000);

  test('two tabs share the document; closed, it opens again', async () => {
    expect(await open('custom-2')).toMatchObject({type: 'rpcResult'});
    for (const handle of ['custom-1', 'custom-2']) {
      expect(await rpc('closeCustomEditor', {handle})).toMatchObject({type: 'rpcResult'});
    }
    expect(await open('custom-3')).toMatchObject({type: 'rpcResult'});
    // Closed while it opens, then opened again at once: the old document must be gone first.
    send({type: 'rpc', id: 900, name: 'closeCustomEditor', args: {handle: 'custom-3'}});
    expect(await open('custom-4')).toMatchObject({type: 'rpcResult'});
  }, 30000);

  test('a file that changes is sent again', async () => {
    await fromPage('custom-4', {type: 'ready'});
    await toPage('custom-4', 'load');
    msgs.splice(0, msgs.length, ...msgs.filter(m => m.type !== 'webviewMessage'));
    await rpc('webviewPanelViewStates', {states: {'custom-4': {active: true, visible: true}}});
    fs.writeFileSync(pdf, '%PDF-1.4\nnew\n%%EOF\n');
    const load = await toPage('custom-4', 'load');
    expect(Buffer.from(load.data.data, 'base64').toString()).toContain('new');
  }, 30000);

  test('a large file is left for its page as a private file, not sent as text, and goes when the page closes', async () => {
    msgs.splice(0, msgs.length, ...msgs.filter(m => m.type !== 'webviewMessage'));
    const large = `%PDF-1.4\n${'x'.repeat(2 * 1024 * 1024)}\n%%EOF\n`;
    fs.writeFileSync(pdf, large);
    const {data} = await toPage('custom-4', 'load');
    expect(data.data).toBeUndefined();
    const file = path.join(tmp, 'eh', 'page-bytes', 'custom-4', data.token);
    expect(fs.readFileSync(file, 'utf8')).toBe(large);
    await rpc('closeCustomEditor', {handle: 'custom-4'});
    expect(fs.existsSync(file)).toBe(false);
  }, 30000);
});
