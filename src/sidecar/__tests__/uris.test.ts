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
    externalText: (uri: {scheme: string}, uriString?: string) => string,
    log: (text: string) => void,
  ) => Record<string, (...args: any[]) => Promise<unknown>>;
};

const text = (uri: {scheme: string; authority?: string; path?: string}, uriString?: string) =>
  uriString ?? `${uri.scheme}://${uri.authority ?? ''}${uri.path ?? ''}`;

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

describe('inbound brcode:// links', () => {
  function fresh() {
    let mod: any;
    jest.isolateModules(() => {
      mod = require('../uris');
    });
    const h = mod.windowHandlers(jest.fn(), text, jest.fn());
    const activate = jest.fn(async () => {});
    const deliver = jest.fn(async () => {});
    const inbound = (uri: {scheme: string; authority?: string; path?: string; query?: string}, confirmed = false) =>
      mod.handleInboundUri(uri, confirmed, (id: string) => id === 'pub.ext', activate, deliver);
    return {h, activate, deliver, inbound};
  }
  const link = {scheme: 'brcode', authority: 'pub.ext', path: '/cb'};

  test('a callback the extension asked for is delivered without a prompt', async () => {
    const {h, deliver, inbound} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, {value: 'Pub.Ext'}, 'Ext');
    await h['MainThreadWindow.$asExternalUri']({scheme: 'brcode', authority: 'pub.ext', path: '/cb'}, {});
    await expect(inbound(link)).resolves.toEqual({status: 'delivered'});
    expect(deliver).toHaveBeenCalledWith(7);
  });

  test('createAppUri gives a brcode uri and counts as asked for', async () => {
    const {h, deliver, inbound} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](3, 'pub.ext', 'Ext');
    await expect(h['MainThreadUrls.$createAppUri']({scheme: 'vscode', authority: 'pub.ext', path: '/cb'})).resolves.toEqual({scheme: 'brcode', authority: 'pub.ext', path: '/cb'});
    await expect(inbound(link)).resolves.toEqual({status: 'delivered'});
    expect(deliver).toHaveBeenCalledWith(3);
  });

  test('a link nobody asked for needs a confirm, then is delivered', async () => {
    const {h, deliver, inbound} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, 'pub.ext', 'Ext');
    await expect(inbound(link)).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    expect(deliver).not.toHaveBeenCalled();
    await expect(inbound(link, true)).resolves.toEqual({status: 'delivered'});
  });

  test('an asked-for callback is consumed once and bound to path and state', async () => {
    const {h, deliver, inbound} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, 'pub.ext', 'Ext');
    const asked = {scheme: 'brcode', authority: 'pub.ext', path: '/cb', query: 'state=s1'};
    await h['MainThreadWindow.$asExternalUri'](asked, {});
    await expect(inbound({...asked, query: 'state=other'})).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    await expect(inbound({...asked, path: '/x'})).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    await expect(inbound({...asked, query: 'code=1&state=s1'})).resolves.toEqual({status: 'delivered'});
    await expect(inbound({...asked, query: 'code=1&state=s1'})).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  test('a request for an authority without its own handler is not recorded', async () => {
    const {h, inbound} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, 'pub.ext', 'Ext');
    await h['MainThreadWindow.$asExternalUri']({scheme: 'brcode', authority: 'other.ext', path: '/cb'}, {});
    await expect(inbound({scheme: 'brcode', authority: 'other.ext', path: '/cb'})).resolves.toEqual({status: 'none'});
  });

  test('an unknown extension id is not activated', async () => {
    const {activate, inbound} = fresh();
    await expect(inbound({scheme: 'brcode', authority: 'nobody.ext'}, true)).resolves.toEqual({status: 'none'});
    expect(activate).not.toHaveBeenCalled();
  });

  test('no handler: activates onUri for the extension, then drops the link', async () => {
    const {activate, deliver, inbound} = fresh();
    await expect(inbound(link, true)).resolves.toEqual({status: 'none'});
    expect(activate).toHaveBeenCalledWith('pub.ext');
    expect(deliver).not.toHaveBeenCalled();
  });

  test('an unregistered handler and other schemes are dropped', async () => {
    const {h, inbound} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, 'pub.ext', 'Ext');
    await h['MainThreadUrls.$unregisterUriHandler'](7);
    await expect(inbound(link, true)).resolves.toEqual({status: 'none'});
    await expect(inbound({scheme: 'vscode', authority: 'pub.ext'}, true)).resolves.toEqual({status: 'none'});
  });
});
