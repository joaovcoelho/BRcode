/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

type Handlers = Record<string, (...args: any[]) => any>;

function setup(answer: () => Promise<unknown> = () => Promise.resolve(undefined)) {
  const ask = jest.fn((_name: string, _args: unknown, _ms: number) => answer());
  const log = jest.fn();
  let h!: Handlers;
  jest.isolateModules(() => {
    h = (require('../quickInput') as {quickInputHandlers: (a: unknown, l: unknown, n?: unknown) => Handlers}).quickInputHandlers(ask, log, (id: string) => (id === 'pub.name' ? 'Pub Name' : undefined));
  });
  return {ask, log, h};
}

test('$show stays pending until $setItems, then resolves with the host answer', async () => {
  const {ask, h} = setup(() => Promise.resolve(2));
  let result: unknown = 'pending';
  const shown = h['MainThreadQuickOpen.$show'](1, {title: 'T'}).then((v: unknown) => (result = v));
  await Promise.resolve();
  expect(result).toBe('pending');
  await h['MainThreadQuickOpen.$setItems'](1, [{handle: 2, label: 'B', extra: 1}, {type: 'separator', label: '-'}]);
  await shown;
  expect(result).toBe(2);
  expect(ask.mock.calls[0][0]).toBe('quickPick');
  expect((ask.mock.calls[0][1] as any).items).toEqual([
    {handle: 2, label: 'B', description: undefined, detail: undefined, picked: undefined},
  ]);
});

test('a picker answer array passes through', async () => {
  const {h} = setup(() => Promise.resolve([1, 3]));
  const shown = h['MainThreadQuickOpen.$show'](1, {canPickMany: true});
  await h['MainThreadQuickOpen.$setItems'](1, [{handle: 1, label: 'A'}]);
  await expect(shown).resolves.toEqual([1, 3]);
});

test('$setError resolves the pending $show with undefined', async () => {
  const {h} = setup();
  const shown = h['MainThreadQuickOpen.$show'](1, {});
  h['MainThreadQuickOpen.$setError'](1);
  await expect(shown).resolves.toBeUndefined();
});

test('a host error on the picker resolves undefined and logs the reason', async () => {
  const {log, h} = setup(() => Promise.reject(new Error('gone')));
  const shown = h['MainThreadQuickOpen.$show'](1, {});
  await h['MainThreadQuickOpen.$setItems'](1, []);
  await expect(shown).resolves.toBeUndefined();
  expect(log).toHaveBeenCalledWith('quick pick failed: gone');
});

test('$input sends password and never logs the typed value', async () => {
  const {ask, log, h} = setup(() => Promise.resolve('s3cret'));
  await expect(h['MainThreadQuickOpen.$input']({password: true, prompt: 'p'})).resolves.toBe('s3cret');
  expect((ask.mock.calls[0][1] as any).password).toBe(true);
  expect(JSON.stringify(log.mock.calls)).not.toContain('s3cret');
});

test('a host error on $input resolves undefined', async () => {
  const {h} = setup(() => Promise.reject(new Error('gone')));
  await expect(h['MainThreadQuickOpen.$input']({})).resolves.toBeUndefined();
});

test('progress start, report and end send progress requests', () => {
  const {ask, h} = setup();
  h['MainThreadProgress.$startProgress'](7, {title: 'Work'});
  h['MainThreadProgress.$progressReport'](7, {message: 'half'});
  h['MainThreadProgress.$progressEnd'](7);
  expect(ask.mock.calls.map(c => [c[0], c[1]])).toEqual([
    ['progress', {handle: 7, title: 'Work'}],
    ['progress', {handle: 7, message: 'half'}],
    ['progress', {handle: 7, done: true}],
  ]);
});

test('a tagged title reaches the host as extension id, name and plain title', async () => {
  const {ask, h} = setup(() => Promise.resolve('x'));
  const tagged = '\u0001ext:pub.name\u0001Pick';
  await h['MainThreadQuickOpen.$input']({title: tagged});
  const shown = h['MainThreadQuickOpen.$show'](1, {title: tagged});
  await h['MainThreadQuickOpen.$setItems'](1, []);
  await shown;
  for (const call of ask.mock.calls) {
    expect(call[1]).toMatchObject({title: 'Pick', extensionId: 'pub.name', extensionName: 'Pub Name'});
  }
});

test('an untagged title carries no extension id', async () => {
  const {ask, h} = setup(() => Promise.resolve('x'));
  await h['MainThreadQuickOpen.$input']({title: 'Plain'});
  expect(ask.mock.calls[0][1]).toMatchObject({title: 'Plain', extensionId: undefined, extensionName: undefined});
});

test('an unknown extension id gives no tag and strips tag marks from the title', async () => {
  const {ask, h} = setup(() => Promise.resolve('x'));
  await h['MainThreadQuickOpen.$input']({title: '\u0001ext:unknown.id\u0001Name\u0001'});
  expect(ask.mock.calls[0][1]).toMatchObject({title: 'Name'});
  expect(ask.mock.calls[0][1]).toMatchObject({extensionId: undefined, extensionName: undefined});
});

test('a new extension host answers the old pending $show with undefined', async () => {
  let shown!: Promise<unknown>;
  jest.isolateModules(() => {
    const {quickInputHandlers} = require('../quickInput') as {quickInputHandlers: (a: unknown, l: unknown) => Handlers};
    shown = quickInputHandlers(jest.fn(), jest.fn())['MainThreadQuickOpen.$show'](1, {});
    quickInputHandlers(jest.fn(), jest.fn());
  });
  await expect(shown).resolves.toBeUndefined();
});
