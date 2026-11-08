/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

jest.mock('../surface.json', () => ({
  MainThreadFoo: {
    $list: 'Promise<array>',
    $flag: 'false',
    $uri: 'Promise<uriArg0>',
    $none: 'undefined',
  },
}));

// require, not import: tsc excludes src/sidecar/*.ts, which pull in vendor sources.
const {createActors} = require('../mainThread') as {
  createActors: (ctx: Record<string, unknown>) => (sid: string) => Record<string, (...args: unknown[]) => unknown>;
};

function setup(extra?: Record<string, (...args: any[]) => unknown>) {
  const log = jest.fn();
  const inventory = new Map<string, Record<string, unknown>>();
  const actor = createActors({log, onActivated: () => {}, commands: new Set<string>(), inventory, extra});
  return {log, inventory, foo: actor('MainThreadFoo')};
}

test('an unknown method answers the empty value of its declared return type', async () => {
  const {foo} = setup();
  const uri = {scheme: 'file', path: '/a.py'};
  await expect(foo.$list()).resolves.toEqual([]);
  expect(foo.$flag()).toBe(false);
  await expect(foo.$uri(uri, {})).resolves.toBe(uri);
  expect(foo.$none()).toBeUndefined();
  expect(setup().foo.$notInTable()).toBeUndefined();
});

test('a real handler wins over the fallback', () => {
  const {foo, inventory} = setup({'MainThreadFoo.$list': () => ['real']});
  expect(foo.$list()).toEqual(['real']);
  expect(inventory.size).toBe(0);
});

test('the inventory counts repeats and records the extension id when an argument carries one', () => {
  const {foo, inventory} = setup();
  foo.$flag();
  foo.$flag();
  foo.$list({value: 'Pub.Ext', _lower: 'pub.ext'});
  foo.$list({identifier: {value: 'Pub.Ext', _lower: 'pub.ext'}});
  expect([...inventory.values()]).toEqual([
    {sid: 'MainThreadFoo', method: '$flag', count: 2, firstSeen: expect.any(Number)},
    {sid: 'MainThreadFoo', method: '$list', extensionId: 'Pub.Ext', count: 2, firstSeen: expect.any(Number)},
  ]);
});

test('each unsupported method is logged once, tagged with its fallback', () => {
  const {foo, log} = setup();
  foo.$list();
  foo.$list();
  foo.$uri({});
  expect(log.mock.calls).toEqual([
    ['MainThreadFoo.$list not supported in BRcode (fallback: array)'],
    ['MainThreadFoo.$uri not supported in BRcode (fallback: uriArg0)'],
  ]);
});

describe('MainThreadMessageService.$showMessage', () => {
  const options = {source: {identifier: {value: 'pub.ext'}, label: 'Ext'}, detail: 'more'};
  const commands = [
    {title: 'Retry', isCloseAffordance: false, handle: 3},
    {title: 'Close', isCloseAffordance: true, handle: 0},
  ];

  function messages(ask?: jest.Mock) {
    const log = jest.fn();
    const actor = createActors({log, onActivated: () => {}, commands: new Set<string>(), inventory: new Map(), ask});
    return {log, svc: actor('MainThreadMessageService')};
  }

  test('the message text is never logged', () => {
    const {log, svc} = messages(jest.fn(() => Promise.resolve(undefined)));
    svc.$showMessage(3, 'secret text', options, []);
    expect(log).toHaveBeenCalledWith('message shown (3) from pub.ext');
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret text');
  });

  test('a message without buttons answers undefined at once and asks the app', () => {
    const ask = jest.fn(() => new Promise(() => {}));
    const {svc} = messages(ask);
    expect(svc.$showMessage(2, 'hi', options, [commands[1]])).toBeUndefined();
    expect(ask).toHaveBeenCalledWith(
      'showMessage',
      {severity: 2, message: 'hi', detail: 'more', extensionId: 'pub.ext', extensionName: 'Ext', items: []},
      600000,
    );
  });

  test('a message with buttons answers the handle the app returns', async () => {
    const {svc} = messages(jest.fn(() => Promise.resolve(3)));
    await expect(svc.$showMessage(3, 'hi', options, commands)).resolves.toBe(3);
  });

  test('a failed ask answers undefined', async () => {
    const {svc} = messages(jest.fn(() => Promise.reject(new Error('gone'))));
    await expect(svc.$showMessage(3, 'hi', options, commands)).resolves.toBeUndefined();
  });

  test('without ask the answer is undefined', () => {
    expect(messages().svc.$showMessage(3, 'hi', options, commands)).toBeUndefined();
  });
});
