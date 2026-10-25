/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** @jest-environment node */
import {execFile} from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

const script = path.join(__dirname, '../vsix-unpack.js');
const body = Buffer.alloc(20 * 1024 * 1024);
for (let i = 0; i < body.length; i++) {
  body[i] = i % 251;
}
const sha = crypto.createHash('sha256').update(body).digest('hex');

const big = Buffer.alloc(64 * 1024 * 1024);
for (let o = 0; o < big.length; o += body.length) {
  body.copy(big, o);
}
const bigSha = crypto.createHash('sha256').update(big).digest('hex');
const files: Record<string, Buffer> = {'/ranged.vsix': body, '/big.vsix': big};
const rangesByUrl: Record<string, number> = {};

let rangeRequests = 0;
let server: http.Server;
let base = '';
const dirs: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/stall.vsix') {
      res.writeHead(200, {'content-length': String(body.length)});
      if (req.method === 'HEAD') {
        res.end();
      } else {
        res.write(body.subarray(0, 1024));
      }
      return;
    }
    if (req.url === '/slow.vsix') {
      res.writeHead(200, {'content-length': String(1024 * 1024)});
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const tick = setInterval(() => res.write(body.subarray(0, 1024)), 100);
      res.on('close', () => clearInterval(tick));
      return;
    }
    const data = files[String(req.url)] || body;
    const ranged = String(req.url) in files;
    const headers: http.OutgoingHttpHeaders = {'content-length': String(data.length)};
    if (ranged) {
      headers['accept-ranges'] = 'bytes';
    }
    const m = ranged && /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range || ''));
    if (m) {
      rangeRequests++;
      rangesByUrl[String(req.url)] = (rangesByUrl[String(req.url)] || 0) + 1;
      const start = Number(m[1]);
      const end = Number(m[2]);
      res.writeHead(206, {
        'content-length': String(end - start + 1),
        'content-range': `bytes ${start}-${end}/${data.length}`,
        'accept-ranges': 'bytes',
      });
      res.end(req.method === 'HEAD' ? undefined : data.subarray(start, end + 1));
      return;
    }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : data);
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as {port: number}).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise(ok => server.close(ok));
  for (const d of dirs) {
    fs.rmSync(d, {recursive: true, force: true});
  }
});

function run(file: string, env: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vsix-dl-'));
  dirs.push(dir);
  return new Promise<{dir: string; code: number; stdout: string; stderr: string}>(ok => {
    execFile(
      process.execPath,
      [script, 'download', `${base}/${file}`, dir, '.download-x.vsix'],
      {env: {...process.env, BRCODE_DL_STALL_MS: '800', ...env}},
      (err, stdout, stderr) => ok({dir, code: err ? Number((err as {code?: number}).code) || 1 : 0, stdout, stderr}),
    );
  });
}

beforeEach(() => {
  rangeRequests = 0;
  for (const k of Object.keys(rangesByUrl)) {
    delete rangesByUrl[k];
  }
});

test('a ranged download uses parallel parts and matches the sha256', async () => {
  const r = await run('ranged.vsix');
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout).sha256).toBe(sha);
  expect(fs.readFileSync(path.join(r.dir, '.download-x.vsix')).equals(body)).toBe(true);
  expect(rangeRequests).toBeGreaterThanOrEqual(4);
});

test('a server without ranges falls back to one stream', async () => {
  const r = await run('plain.vsix');
  expect(r.code).toBe(0);
  expect(JSON.parse(r.stdout).sha256).toBe(sha);
  expect(rangeRequests).toBe(0);
});

test('a stalled download fails with the stall message', async () => {
  const r = await run('stall.vsix');
  expect(r.code).not.toBe(0);
  expect(r.stderr).toContain('no data arrived');
});

test('a download under the minimum speed fails as too slow', async () => {
  const r = await run('slow.vsix', {BRCODE_DL_GRACE_MS: '500', BRCODE_DL_MIN_BPS: '1000000', BRCODE_DL_STALL_MS: '5000'});
  expect(r.code).not.toBe(0);
  expect(r.stderr).toContain('too slow');
});

test('a download whose expected total passes the maximum fails early', async () => {
  const started = Date.now();
  const r = await run('slow.vsix', {
    BRCODE_DL_GRACE_MS: '500',
    BRCODE_DL_MIN_BPS: '1',
    BRCODE_DL_MAX_MS: '3000',
    BRCODE_DL_STALL_MS: '5000',
  });
  expect(Date.now() - started).toBeLessThan(2500);
  expect(r.code).not.toBe(0);
  expect(r.stderr).toContain('would take about');
});

test('files from 64 MiB use 6 parts, smaller files use 4', async () => {
  const large = await run('big.vsix');
  expect(large.code).toBe(0);
  expect(JSON.parse(large.stdout).sha256).toBe(bigSha);
  expect(rangesByUrl['/big.vsix']).toBe(6);
  const small = await run('ranged.vsix');
  expect(small.code).toBe(0);
  expect(JSON.parse(small.stdout).sha256).toBe(sha);
  expect(rangesByUrl['/ranged.vsix']).toBe(4);
});
