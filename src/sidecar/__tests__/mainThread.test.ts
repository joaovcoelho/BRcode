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
  MainThreadTelemetry: {
    $publicLog: 'undefined',
    $getTelemetryLevel: 'Promise<false>',
  },
}));

// require, not import: tsc excludes src/sidecar/*.ts, which pull in vendor sources.
const {createActors} = require('../mainThread') as {
  createActors: (ctx: Record<string, unknown>) => (sid: string) => Record<string, (...args: unknown[]) => unknown>;
};

function setup(extra?: Record<string, (...args: any[]) => unknown>) {
  const log = jest.fn();
  const inventory = new Map<string, Record<string, unknown>>();
  const actor = createActors({log, onActivated: () => {}, inventory, extra});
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

test('a context BRcode does not provide answers empty, without a log line or an inventory entry', async () => {
  const log = jest.fn();
  const inventory = new Map<string, Record<string, unknown>>();
  const telemetry = createActors({log, onActivated: () => {}, commands: new Set<string>(), inventory})('MainThreadTelemetry');
  expect(telemetry.$publicLog('event', {})).toBeUndefined();
  await expect(telemetry.$getTelemetryLevel()).resolves.toBe(false);
  expect(log).not.toHaveBeenCalled();
  expect(inventory.size).toBe(0);
});

test('an unexpected extension error is logged with its message', () => {
  const log = jest.fn();
  const errors = createActors({log, onActivated: () => {}, commands: new Set<string>(), inventory: new Map()})('MainThreadErrors');
  errors.$onUnexpectedError({message: 'boom'});
  expect(log).toHaveBeenCalledWith('extension error: boom');
});

test('a Node error without its message is logged by code, syscall and path', () => {
  const log = jest.fn();
  const errors = createActors({log, onActivated: () => {}, commands: new Set<string>(), inventory: new Map()})('MainThreadErrors');
  errors.$onUnexpectedError({code: 'EACCES', errno: -13, syscall: 'spawn', path: '/x/codex'});
  expect(log).toHaveBeenCalledWith('extension error: EACCES spawn /x/codex');
});
