/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {execFileSync} from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-lic-'));
const DEST = [
  'NOTICE.txt',
  'BRcode-BSL-1.1.txt',
  'vscode-MIT.txt',
  'monaco-editor-MIT.txt',
  'react-native-MIT.txt',
  'node-24.21.0-LICENSE.txt',
  'GPL-2.0.txt',
  'GPL-3.0.txt',
  'cpython-3.13-LICENSE.txt',
  'musl-1.2.6-COPYRIGHT.txt',
  'zlib-1.3.2-LICENSE.txt',
  'MPL-2.0.txt',
  'openssh-10.7p2-LICENCE.txt',
  'GCC-RLE-3.1.txt',
  'pdfjs-6.4.299-components.txt',
  'Apache-2.0.txt',
];

beforeAll(() => {
  execFileSync(process.execPath, [path.join(__dirname, '../../../scripts/copy-licenses.js'), dir]);
});

afterAll(() => {
  fs.rmSync(dir, {recursive: true, force: true});
});

test('copies every license file and lists each in index.html', () => {
  const index = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  for (const name of DEST) {
    expect(fs.existsSync(path.join(dir, name))).toBe(true);
    expect(index).toContain('href="' + name.replace(/\.txt$/, '') + '.html"');
  }
});

test('each license has a readable page with a way back', () => {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  for (const name of DEST) {
    expect(fs.existsSync(path.join(dir, name))).toBe(true);
    const html = fs.readFileSync(path.join(dir, name.replace(/\.txt$/, '') + '.html'), 'utf8');
    const first = fs.readFileSync(path.join(dir, name), 'utf8').split('\n')[0];
    expect(html).toContain('Back to the list');
    expect(html).toContain(esc(first));
  }
});

test('NOTICE.txt in the assets equals the repo NOTICE.txt', () => {
  const repo = fs.readFileSync(path.join(__dirname, '../../../NOTICE.txt'));
  expect(fs.readFileSync(path.join(dir, 'NOTICE.txt')).equals(repo)).toBe(true);
});

test('the notice names the Termux Apache-2.0 code', () => {
  const text = fs.readFileSync(path.join(dir, 'NOTICE.txt'), 'utf8');
  expect(text).toContain('Termux');
  expect(text).toContain('Apache License, Version 2.0');
});
