/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

describe('inbound brcode:// links', () => {
  function fresh() {
    let mod: any;
    jest.isolateModules(() => {
      mod = require('../uris');
    });
    const h = mod.urlHandlers();
    const activate = jest.fn(async () => {});
    const deliver = jest.fn(async () => {});
    const inbound = (uri: {scheme: string; authority?: string; path?: string; query?: string}, confirmed = false) =>
      mod.handleInboundUri(uri, confirmed, (id: string) => id === 'pub.ext', activate, deliver);
    return {h, activate, deliver, inbound, mod};
  }
  const link = {scheme: 'brcode', authority: 'pub.ext', path: '/cb'};

  test('a callback the extension asked for is delivered without a prompt', async () => {
    const {h, deliver, inbound, mod} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, {value: 'Pub.Ext'}, 'Ext');
    const query = mod.remember({scheme: 'brcode', authority: 'pub.ext', path: '/cb'});
    expect(query).toMatch(/^brcode-nonce=[0-9a-f]{32}$/);
    await expect(inbound({...link, query: `code=1&${query}`})).resolves.toEqual({status: 'delivered'});
    expect(deliver).toHaveBeenCalledWith(7);
  });

  test('a callback without its nonce or state is not trusted, even for the asked-for path', async () => {
    const {h, deliver, inbound, mod} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, 'pub.ext', 'Ext');
    mod.remember({scheme: 'brcode', authority: 'pub.ext', path: '/cb', query: 'x=1'});
    await expect(inbound(link)).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    await expect(inbound({...link, query: 'brcode-nonce=forged'})).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    expect(deliver).not.toHaveBeenCalled();
  });

  test('createAppUri gives a brcode uri with a nonce and counts as asked for', async () => {
    const {h, deliver, inbound} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](3, 'pub.ext', 'Ext');
    const appUri = await h['MainThreadUrls.$createAppUri']({scheme: 'vscode', authority: 'pub.ext', path: '/cb', query: 'a=b'});
    expect(appUri).toEqual({scheme: 'brcode', authority: 'pub.ext', path: '/cb', query: expect.stringMatching(/^a=b&brcode-nonce=[0-9a-f]{32}$/)});
    await expect(inbound(appUri)).resolves.toEqual({status: 'delivered'});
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
    const {h, deliver, inbound, mod} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, 'pub.ext', 'Ext');
    const asked = {scheme: 'brcode', authority: 'pub.ext', path: '/cb', query: 'state=s1'};
    mod.remember(asked);
    await expect(inbound({...asked, query: 'state=other'})).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    await expect(inbound({...asked, path: '/x'})).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    await expect(inbound({...asked, query: 'code=1&state=s1'})).resolves.toEqual({status: 'delivered'});
    await expect(inbound({...asked, query: 'code=1&state=s1'})).resolves.toEqual({status: 'confirm', extension: 'Ext'});
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  test('a request for an authority without its own handler is not recorded', async () => {
    const {h, inbound, mod} = fresh();
    await h['MainThreadUrls.$registerUriHandler'](7, 'pub.ext', 'Ext');
    mod.remember({scheme: 'brcode', authority: 'other.ext', path: '/cb'});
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
