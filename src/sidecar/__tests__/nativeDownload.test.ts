/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/**
 * @jest-environment node
 */
/// <reference types="node" />

// FR-6: the Google Play edition downloads no native program for an extension (Antigravity's agy).
export {};

const http = require('http');
const zlib = require('zlib');
const {blockNativeDownloads, holdsNative, REPORT} = require('../../../scripts/eh-caller.cjs');

const ELF = Buffer.concat([Buffer.from('\x7fELF'), Buffer.alloc(9000, 1)]);

/** A tar holding one file, as cli_linux_arm64.tar.gz does. */
function tar(body: Buffer): Buffer {
  const header = Buffer.alloc(512);
  header.write('antigravity');
  header.write('ustar', 257);
  return Buffer.concat([header, body, Buffer.alloc(1024)]);
}

function zip(body: Buffer): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(8, 8);
  header.writeUInt16LE(3, 26);
  return Buffer.concat([header, Buffer.from('agy'), zlib.deflateRawSync(body)]);
}

test('a program is known by its bytes: ELF, or gzip, tar or zip with one first', () => {
  for (const bytes of [ELF, zlib.gzipSync(ELF), tar(ELF), zlib.gzipSync(tar(ELF)).subarray(0, 200), zip(ELF)]) {
    expect(holdsNative(bytes)).toBe(true);
  }
  for (const bytes of [Buffer.from('{"version":"1"}'), zlib.gzipSync(tar(Buffer.from('text'))), zip(Buffer.from('text')), Buffer.alloc(0)]) {
    expect(holdsNative(bytes)).toBe(false);
  }
});

const files: Record<string, [string, Buffer]> = {
  '/agy.tar.gz': ['application/x-tar', zlib.gzipSync(tar(ELF))],
  '/data.zip': ['application/zip', zip(Buffer.alloc(100000, 'a'))],
  '/manifest': ['application/json', Buffer.from('{"url":"x"}')],
};
let server: any;
let base = '';

beforeAll(done => {
  server = http.createServer((req: any, res: any) => {
    const [type, body] = files[req.url];
    res.writeHead(200, {'content-type': type});
    res.end(body);
  });
  server.listen(0, '127.0.0.1', () => {
    base = `http://127.0.0.1:${server.address().port}`;
    done();
  });
});
afterAll(() => server.close());

function watched(caller: string | undefined) {
  const scope = {fetch: globalThis.fetch};
  const mod = {request: http.request, get: http.get};
  blockNativeDownloads('/ext', {global: scope, http: mod, https: {request: jest.fn(), get: jest.fn()}, callerOf: () => caller});
  return {fetch: scope.fetch, get: mod.get};
}

const viaHttp = (get: any, path: string) =>
  new Promise<number>((resolve, reject) => {
    get(base + path, (res: any) => {
      let size = 0;
      res.on('data', (chunk: Buffer) => (size += chunk.length));
      res.on('end', () => resolve(size));
      res.on('error', reject);
    }).on('error', reject);
  });

test("an extension's download of a program fails and is reported; fetch, then http", async () => {
  const write = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const {fetch, get} = watched('google.google-antigravity');
  await expect(fetch(`${base}/agy.tar.gz`)).rejects.toMatchObject({code: 'BRCODE_NATIVE_BLOCKED'});
  await expect(viaHttp(get, '/agy.tar.gz')).rejects.toMatchObject({code: 'BRCODE_NATIVE_BLOCKED'});
  const lines = write.mock.calls.map(c => String(c[0])).filter(l => l.startsWith(REPORT));
  write.mockRestore();
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0].slice(REPORT.length))).toMatchObject({extensionId: 'google.google-antigravity', output: 'BRCODE_NATIVE_BLOCKED'});
});

test('an ordinary download arrives whole, with the response as it was', async () => {
  const {fetch, get} = watched('pub.name');
  for (const [path, [, body]] of Object.entries(files).filter(([name]) => name !== '/agy.tar.gz')) {
    const res = await fetch(base + path);
    expect([res.url, Buffer.from(await res.arrayBuffer()).equals(body)]).toEqual([base + path, true]);
    expect(await viaHttp(get, path)).toBe(body.length);
  }
});

test('a download no extension asked for is not looked at', async () => {
  const {fetch} = watched(undefined);
  expect((await fetch(`${base}/agy.tar.gz`)).ok).toBe(true);
});
