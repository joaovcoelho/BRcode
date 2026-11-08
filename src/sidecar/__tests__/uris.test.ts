/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {windowHandlers} = require('../uris') as {
  windowHandlers: (
    ask: (name: string, args: unknown, timeoutMs: number) => Promise<unknown>,
    uriText: (uri: {scheme: string}) => string,
    log: (text: string) => void,
  ) => Record<string, (...args: any[]) => Promise<unknown>>;
};

const text = (uri: {scheme: string; authority?: string; path?: string}) => `${uri.scheme}://${uri.authority ?? ''}${uri.path ?? ''}`;

function setup(answer: Promise<unknown> = Promise.resolve(null)) {
  const ask = jest.fn(() => answer);
  const log = jest.fn();
  return {ask, log, h: windowHandlers(ask, text, log)};
}

test.each(['https', 'http', 'mailto', 'HTTPS'])('openExternal of a %s uri opens it and answers true', async scheme => {
  const {ask, h} = setup();
  await expect(h['MainThreadWindow.$openUri']({scheme, authority: 'a.example', path: '/x'}, undefined, {})).resolves.toBe(true);
  expect(ask).toHaveBeenCalledWith('openExternal', `${scheme}://a.example/x`, expect.any(Number));
});

test('openExternal keeps the exact string the extension passed', async () => {
  const {ask, h} = setup();
  await h['MainThreadWindow.$openUri']({scheme: 'https'}, 'https://a.example/cb?code=a%26b', {});
  expect(ask).toHaveBeenCalledWith('openExternal', 'https://a.example/cb?code=a%26b', expect.any(Number));
});

test('openExternal answers false when the app cannot open the link', async () => {
  const {log, h} = setup(Promise.reject(new Error('no activity')));
  await expect(h['MainThreadWindow.$openUri']({scheme: 'https'}, 'https://a.example', {})).resolves.toBe(false);
  expect(log).toHaveBeenCalledWith('openExternal failed: no activity');
});

test.each(['http', 'vscode', 'brcode'])('asExternalUri passes a %s uri through unchanged', async scheme => {
  const {h} = setup();
  const uri = {scheme, authority: 'localhost:54545', path: '/callback'};
  await expect(h['MainThreadWindow.$asExternalUri'](uri, {})).resolves.toBe(uri);
});
