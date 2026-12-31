/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

jest.mock('../../../vendor/vscode/src/vs/base/common/buffer', () => ({VSBuffer: {}}));

// Typed by hand: the module's own types would pull the vendor sources into the app's type check.
const {createPageBytes, inlineBytes, mayFetchOwnOrigin, LARGE_BYTES} = require('../webviewBytes') as {
  createPageBytes: () => {
    start: (dir: string) => void;
    html: (handle: string, html: string) => void;
    put: (handle: string, bytes: Uint8Array) => string | undefined;
    drop: (handle: string) => void;
  };
  inlineBytes: (message: string, buffers: Array<{buffer: Uint8Array}>, keep?: (b: Uint8Array) => string | undefined) => string;
  mayFetchOwnOrigin: (html: string) => boolean;
  LARGE_BYTES: number;
};

const csp = (policy: string) => `<head><meta http-equiv="Content-Security-Policy" content="${policy}"></head>`;

test('a page may fetch its own origin unless its own CSP says otherwise', () => {
  expect(mayFetchOwnOrigin('<p>no policy</p>')).toBe(true);
  expect(mayFetchOwnOrigin(csp("default-src 'none'; connect-src 'self' https://*.vscode-cdn.net"))).toBe(true);
  expect(mayFetchOwnOrigin(csp("default-src &#39;self&#39;"))).toBe(true);
  expect(mayFetchOwnOrigin(csp("script-src 'nonce-a'"))).toBe(true);
  expect(mayFetchOwnOrigin(csp("default-src 'none'"))).toBe(false);
  expect(mayFetchOwnOrigin(csp("default-src 'self'; connect-src https://*.vscode-cdn.net"))).toBe(false);
  expect(mayFetchOwnOrigin(csp("default-src 'self'") + csp("connect-src 'none'"))).toBe(false);
  expect(mayFetchOwnOrigin('<meta http-equiv=Content-Security-Policy content=default-src>')).toBe(false);
});

test('only a large buffer, for a page that may fetch it, is left as a private file with a random token', () => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'brbytes-'));
  fs.mkdirSync(path.join(state, 'page-bytes', 'old'), {recursive: true});
  const store = createPageBytes();
  const large = new Uint8Array(LARGE_BYTES + 1).fill(3);
  expect(store.put('custom-1', large)).toBeUndefined();
  store.start(state);
  expect(fs.existsSync(path.join(state, 'page-bytes', 'old'))).toBe(false);

  const token = store.put('custom-1', large)!;
  expect(token).toMatch(/^[0-9a-f]{32}$/);
  expect(store.put('custom-1', large)).not.toBe(token);
  const file = path.join(state, 'page-bytes', 'custom-1', token);
  expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  expect(fs.readFileSync(file).equals(Buffer.from(large))).toBe(true);
  expect(store.put('custom-1', new Uint8Array(LARGE_BYTES))).toBeUndefined();
  expect(store.put('../x', large)).toBeUndefined();
  store.html('custom-2', csp("default-src 'none'"));
  expect(store.put('custom-2', large)).toBeUndefined();

  store.drop('custom-1');
  expect(fs.existsSync(file)).toBe(false);
  fs.rmSync(state, {recursive: true, force: true});
});

test('the message carries the token in place of the bytes', () => {
  const message = JSON.stringify({data: {$$vscode_array_buffer_reference$$: true, index: 0}});
  const buffers = [{buffer: new Uint8Array([1, 2])}];
  expect(JSON.parse(inlineBytes(message, buffers, () => 'abc')).data).toMatchObject({token: 'abc'});
  expect(JSON.parse(inlineBytes(message, buffers, () => 'abc')).data.data).toBeUndefined();
  expect(JSON.parse(inlineBytes(message, buffers, () => undefined)).data.data).toBe('AQI=');
});
