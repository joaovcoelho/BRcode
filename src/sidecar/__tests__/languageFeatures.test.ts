/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Desktop integration (U7): the brcode-lang-fixture extension on the real vendor extension host
// answers completion, hover and definition, reports diagnostics and writes an output channel.
// Skips like handshake.test.ts when the vendor EH bundle is absent.

import {execFileSync, spawn, type ChildProcess} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {pathToFileURL} from 'url';

const ROOT = path.resolve(__dirname, '../../..');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/out-brcode-eh'));
const FIXTURE = path.join(ROOT, 'src/host/__tests__/fixtures/brcode-lang-fixture');

type Msg = {type: string; [key: string]: unknown};

(HAVE_VENDOR ? describe : describe.skip)('sidecar language features', () => {
  let tmp = '';
  let child: ChildProcess;
  const msgs: Msg[] = [];
  let posixRoot = '';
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
  const rpc = async (name: string, args: object): Promise<unknown> => {
    const id = ++seq;
    send({type: 'rpc', id, name, args});
    return (await waitFor(m => m.type === 'rpcResult' && m.id === id)).result;
  };
  const fileUri = (name: string) => pathToFileURL(path.join(posixRoot, name)).toString();

  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brl-'));
    const dist = path.join(tmp, 'dist');
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-eh.js'), '--out', dist, '--skip-install'], {stdio: 'ignore'});
    posixRoot = path.join(tmp, 'workspaces', 'abc123');
    const extensionsDir = path.join(tmp, 'extensions');
    fs.mkdirSync(posixRoot, {recursive: true});
    fs.cpSync(FIXTURE, path.join(extensionsDir, 'brcode.brcode-lang-fixture-0.0.1'), {recursive: true});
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
    await waitFor(m => m.type === 'activated' && m.id === 'brcode.brcode-lang-fixture');
  }, 180000);

  afterAll(() => {
    child?.kill();
    fs.rmSync(tmp, {recursive: true, force: true});
  });

  test('a plaintext completion provider answers on a .txt document', async () => {
    send({type: 'document', uri: fileUri('a.txt'), text: 'one\ntwo\n', versionId: 1});
    const items = await rpc('provideCompletionItems', {uri: fileUri('a.txt'), line: 2, column: 4});
    expect(items).toEqual([{label: '1|two', insertText: 'hello'}]);
  }, 30000);

  test('a completion right after typing "." sees the "." at the request versionId', async () => {
    const items = await rpc('provideCompletionItems', {uri: fileUri('a.txt'), line: 2, column: 5, text: 'one\ntwo.\n', versionId: 7});
    expect(items).toEqual([{label: '7|two.', insertText: 'hello'}]);
  }, 30000);

  test('hover and definition answer on plaintext, reading a clean file from disk', async () => {
    fs.writeFileSync(path.join(posixRoot, 'c.txt'), 'saved\n');
    expect(await rpc('provideCompletionItems', {uri: fileUri('c.txt'), line: 1, column: 3})).toEqual([{label: '1|sa', insertText: 'hello'}]);
    expect(await rpc('provideHover', {uri: fileUri('a.txt'), line: 1, column: 1})).toBe('**hello** from fixture');
    expect(await rpc('provideDefinition', {uri: fileUri('a.txt'), line: 2, column: 1})).toEqual({uri: fileUri('a.txt'), line: 1});
  }, 30000);

  test('a throwing or hanging provider answers empty within 2 s (the Hermes RPC timeout)', async () => {
    const uri = fileUri('b.fixture');
    send({type: 'document', uri, text: 'x', versionId: 1});
    const t0 = Date.now();
    expect(await rpc('provideCompletionItems', {uri, line: 1, column: 2})).toEqual([]);
    expect(await rpc('provideHover', {uri, line: 1, column: 1})).toBe('');
    expect(Date.now() - t0).toBeLessThan(2000);
  }, 30000);

  test('vscode.execute*Provider commands are answered by the bridge in vendor shapes', async () => {
    send({type: 'document', uri: fileUri('a.txt'), text: 'one\ntwo\n', versionId: 1});
    const api = (await rpc('executeContributedCommand', {id: 'fixture.api'})) as Record<string, any[]>;
    expect(api.references).toHaveLength(1);
    expect(api.references[0].range).toEqual([{line: 0, character: 0}, {line: 0, character: 3}]);
    expect(api.references[0].uri.path).toBe(new URL(fileUri('a.txt')).pathname);
    expect(api.symbols.map(s => [s.name, s.containerName])).toEqual([['sym:q', 'cont']]);
    expect(api.noSymbols).toEqual([]);
    expect(api.definitions).toHaveLength(1);
    expect(api.hovers).toEqual([['**hello** from fixture']]);
  }, 30000);

  test('diagnostics arrive as MarkerDTO and appendLine reaches the output channel', async () => {
    const diag = await waitFor(m => m.type === 'diagnostics' && m.uri === fileUri('a.txt'));
    expect(diag.items).toEqual([{severity: 'warning', line: 3, column: 1, endLine: 3, endColumn: 8, message: 'unexpected token'}]);
    const out = await waitFor(m => m.type === 'output' && m.name === 'fixture');
    expect(out.text).toContain('hi');
  }, 30000);
});
