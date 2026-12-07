/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {watchDownloads, recentUrls} = require('../../../scripts/eh-caller.cjs') as {
  watchDownloads: (dir: string, rewrites: unknown[], env: unknown) => void;
  recentUrls: (id: string) => string[];
};

const FROM = 'https://dl.example/linux-arm/cli_linux_arm64.tar.gz';
const TO = 'https://dl.example/linux-arm-musl/cli_linux_arm64_musl.tar.gz';
const rule = {extensionId: 'pub.name', from: FROM, to: TO};

function run(rewrites: unknown[], caller: string | undefined) {
  const calls: unknown[][] = [];
  const make = (name: string) => jest.fn((...args: unknown[]) => void calls.push([name, ...args]));
  const env = {http: {request: make('http.request'), get: make('http.get')}, https: {request: make('https.request'), get: make('https.get')}, global: {fetch: jest.fn(async (...args: unknown[]) => void calls.push(['fetch', ...args]))}, callerOf: () => caller};
  watchDownloads('/ext', rewrites, env);
  return {env, calls};
}

test('fetch of the matching extension is rewritten and keeps the query', async () => {
  const {env, calls} = run([rule], 'Pub.Name');
  await env.global.fetch(`${FROM}?sig=abc`, {method: 'GET'});
  expect(calls).toEqual([['fetch', `${TO}?sig=abc`, {method: 'GET'}]]);
});

test('another extension, a non-matching url and a POST are left alone', async () => {
  const other = run([rule], 'pub.other');
  await other.env.global.fetch(FROM);
  expect(other.calls).toEqual([['fetch', FROM]]);
  const same = run([rule], 'pub.name');
  await same.env.global.fetch('https://dl.example/other.json');
  await same.env.global.fetch(FROM, {method: 'POST'});
  expect(same.calls).toEqual([['fetch', 'https://dl.example/other.json'], ['fetch', FROM, {method: 'POST'}]]);
});

test('https.get with a string url and with options is rewritten, query kept', () => {
  const {env, calls} = run([rule], 'pub.name');
  const cb = () => {};
  env.https.get(`${FROM}?x=1`, cb);
  env.https.get({protocol: 'https:', hostname: 'dl.example', path: '/linux-arm/cli_linux_arm64.tar.gz?x=2', headers: {a: 'b'}});
  expect(calls[0].slice(0, 1)).toEqual(['https.get']);
  expect(calls[0][1]).toMatchObject({protocol: 'https:', hostname: 'dl.example', path: '/linux-arm-musl/cli_linux_arm64_musl.tar.gz?x=1'});
  expect(calls[0][2]).toBe(cb);
  expect(calls[1][1]).toMatchObject({hostname: 'dl.example', path: '/linux-arm-musl/cli_linux_arm64_musl.tar.gz?x=2', headers: {a: 'b'}});
});

test('GET urls are remembered without query or fragment, newest 30 only', async () => {
  const {env} = run([], 'pub.mem');
  for (let i = 0; i < 35; i++) {
    await env.global.fetch(`https://h.example/f${i}?token=secret#frag`);
  }
  await env.global.fetch('https://h.example/post', {method: 'POST'});
  const urls = recentUrls('pub.mem');
  expect(urls).toHaveLength(30);
  expect(urls[29]).toBe('https://h.example/f34');
  expect(urls.join()).not.toMatch(/secret|frag|post/);
});
