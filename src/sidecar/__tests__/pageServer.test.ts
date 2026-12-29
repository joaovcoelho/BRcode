/**
 * @jest-environment node
 *
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {createPageServer} from '../pageServer';

let top: string;
let root: string;
const pages = createPageServer();
const page = () => ({root, file: 'dash/my page.html', scripts: false});

function get(url: string, headers: http.OutgoingHttpHeaders = {}): Promise<{status?: number; type?: string; csp?: string; text: string}> {
  return new Promise((resolve, reject) => {
    // The path as it is: URL would resolve the dots away.
    const [, host, port, rest] = /^http:\/\/([^:]+):(\d+)(.*)$/.exec(url)!;
    http
      .get({host, port, path: rest, headers, agent: false}, res => {
        let text = '';
        res.on('data', data => (text += data));
        res.on('end', () => resolve({status: res.statusCode, type: res.headers['content-type'], csp: res.headers['content-security-policy'] as string, text}));
      })
      .on('error', reject);
  });
}

beforeAll(() => {
  top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pages-')));
  root = path.join(top, 'work');
  fs.mkdirSync(path.join(root, 'dash'), {recursive: true});
  fs.mkdirSync(path.join(root, '.git'));
  for (const [name, text] of Object.entries({'dash/my page.html': 'saved', 'dash/a.css': 'b{}', '.env': 'KEY', '.git/config': 'x', '../secret.txt': 's'})) {
    fs.writeFileSync(path.join(root, name), text);
  }
  fs.symlinkSync(path.join(top, 'secret.txt'), path.join(root, 'link.txt'));
  fs.symlinkSync(path.join(root, '.env'), path.join(root, 'env.txt'));
});
afterAll(() => {
  pages.close(page());
  fs.rmSync(top, {recursive: true});
});

test('US2-AC6, AC7: the page and the files it uses are served, again and again, and hidden files are not', async () => {
  const url = await pages.open(page());
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[\w-]{32}\/dash\/my%20page\.html$/);
  const base = url.replace('/dash/my%20page.html', '');
  expect(await get(url)).toMatchObject({status: 200, type: 'text/html; charset=utf-8', text: 'saved'});
  expect((await get(url)).text).toBe('saved');
  expect(await get(`${base}/dash/a.css`)).toMatchObject({status: 200, type: 'text/css; charset=utf-8', text: 'b{}'});
  const answers = await Promise.all(['.env', '.git/config', 'env.txt', 'link.txt', '../secret.txt', '%2e%2e/secret.txt', 'none.txt', 'dash'].map(async p => (await get(`${base}/${p}`)).status));
  expect(answers.slice(0, 4)).toEqual([403, 403, 403, 403]);
  expect(answers.slice(4).every(status => status === 403 || status === 404)).toBe(true);
});

test('without the address nothing is served, also to a site that points its name at the phone', async () => {
  const url = await pages.open(page());
  expect((await get(url.replace(/\/[\w-]{32}\//, '/guess/'))).status).toBe(404);
  expect((await get(url, {host: 'evil.example'})).status).toBe(403);
});

test('FR-14: scripts run only with the yes, unsaved text shows, and a closed page is gone', async () => {
  expect((await get(await pages.open(page()))).csp).toMatch(/^default-src 'none'/);
  const url = await pages.open({...page(), scripts: true, html: 'unsaved'});
  expect(await get(url)).toMatchObject({text: 'unsaved', csp: expect.stringMatching(/^default-src 'self' https:/)});
  fs.writeFileSync(path.join(root, 'dash/frame.html'), 'frame');
  expect((await get(url.replace('my%20page', 'frame'))).csp).toMatch(/^default-src 'none'/);
  pages.close(page());
  await expect(get(url)).rejects.toThrow('ECONNREFUSED');
});
