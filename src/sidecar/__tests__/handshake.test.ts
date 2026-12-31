/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Desktop integration: the bundled sidecar forks the real vendor extension host, reaches
// Initialized, activates the brcode-noop fixture and runs its command. Needs the vendor EH
// bundle (node scripts/build-eh.js); skips with a message when it is absent (CI quality job),
// fails instead when BRCODE_REQUIRE_EH=1 (CI android job).

import {execFileSync, spawn, type ChildProcess} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const FIXTURE = path.join(ROOT, 'src/host/__tests__/fixtures/brcode-noop');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));

if (!HAVE_VENDOR && process.env.BRCODE_REQUIRE_EH === '1') {
  throw new Error('BRCODE_REQUIRE_EH=1 but vendor/vscode is absent (run git submodule update --init)');
}
if (!HAVE_VENDOR) {
  console.log('sidecar integration tests skipped: vendor/vscode is absent (run git submodule update --init)');
}

type Msg = {type: string; [key: string]: unknown};

let tmp = '';
let dist = '';

function startSidecar(trusted: boolean, preArgs: string[] = []) {
  const files = fs.mkdtempSync(path.join(tmp, 'f'));
  const posixRoot = path.join(files, 'workspaces', 'abc123');
  const extensionsDir = path.join(files, 'extensions');
  fs.mkdirSync(posixRoot, {recursive: true});
  fs.cpSync(FIXTURE, path.join(extensionsDir, 'brcode.brcode-noop-0.0.1'), {recursive: true});
  const child: ChildProcess = spawn(process.execPath, [...preArgs, path.join(dist, 'sidecar.js')], {
    cwd: posixRoot,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: {...process.env, BRCODE_STRICT_SERVICES: '1'},
  });
  const msgs: Msg[] = [];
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
  send({
    type: 'start',
    posixRoot,
    extensionsDir,
    stateDir: path.join(files, 'eh'),
    trusted,
    disabledExtensionIds: [],
    quality: 'stable',
  });
  return {child, msgs, send, waitFor, files, extensionsDir};
}

const children: ChildProcess[] = [];

(HAVE_VENDOR ? describe : describe.skip)('sidecar + vendor extension host', () => {
  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brs-'));
    dist = path.join(tmp, 'dist');
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-eh.js'), '--out', dist], {
      stdio: 'ignore',
    });
  }, 180000);

  afterEach(() => {
    children.splice(0).forEach(c => c.kill());
  });

  afterAll(() => {
    fs.rmSync(tmp, {recursive: true, force: true});
  });

  test('reaches initialized, activates the * fixture and runs its command', async () => {
    const s = startSidecar(true);
    children.push(s.child);
    const cmds = await s.waitFor(m => m.type === 'commands');
    const installed = (cmds.items as Array<{extensionId: string}>).filter(c => c.extensionId !== 'vscode.pdf-preview');
    expect(installed).toEqual([{id: 'brcodeNoop.hello', title: 'BRcode Noop: Hello', extensionId: 'brcode.brcode-noop'}]);
    const init = await s.waitFor(m => m.type === 'initialized');
    // The fixture and the built-in PDF preview.
    expect(init.extensions).toBe(2);
    // The socket lives under stateDir/run (filesDir/eh/run on device), never /tmp.
    expect(String(init.socket).startsWith(path.join(s.files, 'eh', 'run') + path.sep)).toBe(true);
    await s.waitFor(m => m.type === 'activated' && m.id === 'brcode.brcode-noop');
    s.send({type: 'rpc', id: 1, name: 'executeContributedCommand', args: 'brcodeNoop.hello'});
    const res = await s.waitFor(m => m.type === 'rpcResult' && m.id === 1);
    expect(res.result).toBe('hello 1');
    // Unbuilt services answer and say so instead of hanging the host.
    expect(s.msgs.some(m => m.type === 'log' && /not supported in BRcode/.test(String(m.text)))).toBe(true);
  }, 30000);

  test('under the preload the host reads linux and BRCODE_REAL_PLATFORM=android', async () => {
    const fake = path.join(tmp, 'fake-android.cjs');
    fs.writeFileSync(fake, "Object.defineProperty(process, 'platform', {value: 'android'});\n");
    const s = startSidecar(true, ['--require', fake, '--require', path.join(dist, 'eh-preload.cjs')]);
    children.push(s.child);
    const line = await s.waitFor(m => m.type === 'log' && /brcode-noop activated/.test(String(m.text)));
    expect(line.text).toContain('platform=linux os=linux real=android');
  }, 30000);

  test('a delta adds an NLS-titled extension with its configuration defaults, then removes it', async () => {
    const s = startSidecar(true);
    children.push(s.child);
    await s.waitFor(m => m.type === 'initialized');
    const dir = path.join(s.extensionsDir, 'brcode.brcode-nls-0.0.1');
    fs.mkdirSync(dir);
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'brcode-nls',
        publisher: 'brcode',
        version: '0.0.1',
        main: './extension.js',
        activationEvents: ['onStartupFinished'], // already fired: activated by id after the delta
        contributes: {
          commands: [{command: 'brcodeNls.hi', title: '%hi.title%', category: '%cat%'}],
          configuration: {properties: {'brcodeNls.greeting': {type: 'string', default: 'hi'}}},
        },
      }),
    );
    fs.writeFileSync(path.join(dir, 'package.nls.json'), JSON.stringify({'hi.title': 'Say Hi', cat: 'NLS'}));
    fs.writeFileSync(
      path.join(dir, 'extension.js'),
      "exports.activate = () => { require('vscode').commands.registerCommand('brcodeNls.hi', () => require('vscode').workspace.getConfiguration('brcodeNls').get('greeting')); };\n",
    );
    s.send({type: 'delta', disabledExtensionIds: []});
    const added = await s.waitFor(m => m.type === 'commands' && Array.isArray(m.items) && m.items.length > 0 && !!m.removed);
    expect(added.items).toEqual([{id: 'brcodeNls.hi', title: 'NLS: Say Hi', extensionId: 'brcode.brcode-nls'}]);
    await s.waitFor(m => m.type === 'activated' && m.id === 'brcode.brcode-nls');
    s.send({type: 'rpc', id: 7, name: 'executeContributedCommand', args: 'brcodeNls.hi'});
    expect((await s.waitFor(m => m.type === 'rpcResult' && m.id === 7)).result).toBe('hi');
    s.send({type: 'delta', disabledExtensionIds: ['brcode.brcode-nls']});
    const gone = await s.waitFor(m => m.type === 'commands' && Array.isArray(m.removed) && m.removed.length > 0);
    expect(gone.removed).toEqual(['brcodeNls.hi']);
  }, 30000);

  test('extensions in a trusted workspace see it as trusted', async () => {
    const s = startSidecar(true);
    children.push(s.child);
    await s.waitFor(m => m.type === 'initialized');
    const dir = path.join(s.extensionsDir, 'brcode.brcode-trust-0.0.1');
    fs.mkdirSync(dir);
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'brcode-trust',
        publisher: 'brcode',
        version: '0.0.1',
        main: './extension.js',
        activationEvents: ['onStartupFinished'],
        contributes: {commands: [{command: 'brcodeTrust.get', title: 'Trust'}]},
      }),
    );
    fs.writeFileSync(
      path.join(dir, 'extension.js'),
      "exports.activate = () => { const v = require('vscode'); v.commands.registerCommand('brcodeTrust.get', () => v.workspace.isTrusted); };\n",
    );
    s.send({type: 'delta', disabledExtensionIds: []});
    await s.waitFor(m => m.type === 'activated' && m.id === 'brcode.brcode-trust');
    s.send({type: 'rpc', id: 9, name: 'executeContributedCommand', args: 'brcodeTrust.get'});
    expect((await s.waitFor(m => m.type === 'rpcResult' && m.id === 9)).result).toBe(true);
  }, 30000);

  test('an untrusted workspace runs in restricted mode', async () => {
    const s = startSidecar(false);
    children.push(s.child);
    const init = await s.waitFor(m => m.type === 'initialized');
    // The built-in PDF preview declares that it works in a folder that is not trusted; it waits for a PDF.
    expect(init).toMatchObject({extensions: 1, restricted: 1});
    const listed = (await s.waitFor(m => m.type === 'commands')).items as Array<{extensionId: string}>;
    expect(new Set(listed.map(c => c.extensionId))).toEqual(new Set(['vscode.pdf-preview']));
    await new Promise<void>(r => setTimeout(r, 500));
    expect(s.msgs.some(m => m.type === 'activated')).toBe(false);
  }, 30000);
});
