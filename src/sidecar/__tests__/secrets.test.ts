/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {secretHandlers} = require('../secrets') as {
  secretHandlers: (
    ask: (name: string, args: unknown, timeoutMs: number) => Promise<unknown>,
    ext: () => {$onDidChangePassword: (e: {extensionId: string; key: string}) => Promise<void>},
  ) => Record<string, (...args: any[]) => Promise<unknown>>;
};

function setup(answer: Promise<unknown> = Promise.resolve(null)) {
  const ask = jest.fn(() => answer);
  const changed = jest.fn(async () => {});
  return {ask, changed, h: secretHandlers(ask, () => ({$onDidChangePassword: changed}))};
}

test('a set asks the app and fires the change event', async () => {
  const {ask, changed, h} = setup();
  await h['MainThreadSecretState.$setPassword']('pub.ext', 'token', 'v');
  expect(ask).toHaveBeenCalledWith('secretSet', {extensionId: 'pub.ext', key: 'token', value: 'v'}, 10000);
  expect(changed).toHaveBeenCalledWith({extensionId: 'pub.ext', key: 'token'});
});

test('a get for an unset key returns undefined', async () => {
  const {h} = setup(Promise.resolve(null));
  await expect(h['MainThreadSecretState.$getPassword']('pub.ext', 'k')).resolves.toBeUndefined();
});

test('a delete fires the change event', async () => {
  const {ask, changed, h} = setup();
  await h['MainThreadSecretState.$deletePassword']('pub.ext', 'k');
  expect(ask).toHaveBeenCalledWith('secretDelete', {extensionId: 'pub.ext', key: 'k'}, 10000);
  expect(changed).toHaveBeenCalledWith({extensionId: 'pub.ext', key: 'k'});
});

test('getKeys passes an array through and maps anything else to an empty list', async () => {
  await expect(setup(Promise.resolve(['a', 'b'])).h['MainThreadSecretState.$getKeys']('pub.ext')).resolves.toEqual(['a', 'b']);
  await expect(setup(Promise.resolve(null)).h['MainThreadSecretState.$getKeys']('pub.ext')).resolves.toEqual([]);
});

test('an app error rejects the call and fires no event', async () => {
  const {changed, h} = setup(Promise.reject(new Error('SecretFailed')));
  await expect(h['MainThreadSecretState.$setPassword']('pub.ext', 'k', 'v')).rejects.toThrow('SecretFailed');
  expect(changed).not.toHaveBeenCalled();
});
