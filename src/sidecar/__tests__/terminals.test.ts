/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {createTerminals} = require('../terminals') as {
  createTerminals: (
    ask: (name: string, args: unknown, timeoutMs: number) => Promise<unknown>,
    proxy: () => Record<string, (...args: any[]) => void>,
    log: (text: string) => void,
  ) => {handlers: Record<string, (...args: any[]) => Promise<void>>; onEvent: (event: Record<string, unknown>) => void};
};

/** Every call to the extension host and to the app, in order. */
function setup(create: () => Promise<unknown> = async () => ({id: 7, name: 'build', pid: 70})) {
  const calls: unknown[][] = [];
  const ask = jest.fn((name: string, args: unknown) => {
    calls.push([name, args]);
    return name === 'terminalCreate' ? create() : Promise.resolve(undefined);
  });
  const record = (name: string) => (...args: unknown[]) => void calls.push([name, ...args]);
  const proxy = {
    $acceptTerminalOpened: record('opened'),
    $acceptTerminalProcessId: record('pid'),
    $acceptTerminalClosed: record('closed'),
    $acceptActiveTerminalChanged: record('active'),
    $acceptTerminalTitleChange: record('title'),
  };
  const log = jest.fn();
  const t = createTerminals(ask, () => proxy, log);
  const h = (method: string, ...args: unknown[]) => t.handlers[`MainThreadTerminalService.${method}`](...args);
  const names = () => calls.map(c => c[0]);
  return {ask, calls, names, log, h, onEvent: t.onEvent};
}

test('create sends opened with the launch config before it resolves, then the pid', async () => {
  const {calls, h} = setup();
  const config = {name: 'build', shellPath: '/bin/zsh', shellArgs: ['-l'], cwd: '/w', env: {A: '1'}, hideFromUser: false};
  await h('$createTerminal', 'uuid', config).then(() => calls.push(['resolved']));
  expect(calls.slice(1)).toEqual([
    ['opened', 7, 'uuid', 'build', {name: 'build', executable: '/bin/zsh', args: ['-l'], cwd: '/w', env: {A: '1'}, hideFromUser: false}],
    ['pid', 7, 70],
    ['resolved'],
  ]);
});

test('calls made before the app answers run after create, in order', async () => {
  let answer!: (value: unknown) => void;
  const {calls, names, h} = setup(() => new Promise(r => (answer = r)));
  const done = [h('$createTerminal', 'uuid', {}), h('$show', 'uuid', false), h('$sendText', 'uuid', 'ls', true)];
  expect(names()).toEqual(['terminalCreate']);
  answer({id: 7, name: 'bash', pid: 70});
  await Promise.all(done);
  expect(names()).toEqual(['terminalCreate', 'opened', 'pid', 'terminalShow', 'terminalWrite']);
  expect(calls[4][1]).toEqual({id: 7, data: 'ls\r'});
});

test.each([
  ['a\nb', true, 'a\rb\r'],
  ['a\r\nb', false, 'a\rb'],
  ['x\r', true, 'x\r'],
  ['x', false, 'x'],
])('sendText(%j, %s) writes %j', async (text, execute, data) => {
  const {ask, h} = setup();
  await h('$sendText', 3, text, execute);
  expect(ask.mock.calls).toEqual([['terminalWrite', {id: 3, data}, 10_000]]);
});

test('hide and dispose reach the app; the close carries the reason it sends back', async () => {
  const {calls, h, onEvent} = setup();
  await h('$createTerminal', 'uuid', {});
  await h('$hide', 'uuid');
  await h('$dispose', 7);
  onEvent({kind: 'closed', id: 7, reason: 4});
  expect(calls.slice(-3)).toEqual([['terminalHide', {id: 7}], ['terminalDispose', {id: 7}], ['closed', 7, undefined, 4]]);
});

test('a user terminal is opened without an extension id', () => {
  const {calls, onEvent} = setup();
  onEvent({kind: 'opened', terminal: {id: 2, name: 'Terminal 1', pid: 20, cwd: '/w', hideFromUser: false}});
  expect(calls).toEqual([
    ['opened', 2, undefined, 'Terminal 1', {name: 'Terminal 1', cwd: '/w', hideFromUser: false}],
    ['pid', 2, 20],
  ]);
});

test('a close or active change that beats the open is held until after it', async () => {
  const {names, h, onEvent} = setup();
  const done = h('$createTerminal', 'uuid', {});
  onEvent({kind: 'active', id: 7});
  onEvent({kind: 'closed', id: 7, exitCode: 0, reason: 2});
  await done;
  expect(names()).toEqual(['terminalCreate', 'opened', 'pid', 'active', 'closed']);
});

test.each([
  ['the app refuses or fails the spawn', async () => ({id: 9, name: 'bash', error: 'outside posixRoot'})],
  ['the request itself fails', () => Promise.reject(new Error('timed out'))],
])('when %s, the terminal is opened and closed with reason Process', async (_, create) => {
  const {calls, names, h} = setup(create);
  await h('$createTerminal', 'uuid', {cwd: '/nope'});
  await h('$sendText', 'uuid', 'ls', true);
  expect(names()).toEqual(['terminalCreate', 'opened', 'closed']);
  expect(calls[2].slice(2)).toEqual([undefined, 2]);
});

test('a pseudoterminal spawns nothing and is logged as not supported once', async () => {
  const {ask, names, log, h} = setup();
  await h('$createTerminal', 'a', {isExtensionCustomPtyTerminal: true});
  await h('$createTerminal', 'b', {isExtensionCustomPtyTerminal: true});
  expect(ask).not.toHaveBeenCalled();
  expect(names()).toEqual(['opened', 'closed', 'opened', 'closed']);
  expect(log).toHaveBeenCalledTimes(1);
});

test('a replay opens every live terminal, then names the active one', () => {
  const {names, calls, onEvent} = setup();
  onEvent({kind: 'replay', active: 2, terminals: [{id: 1, name: 'a', pid: 10}, {id: 2, name: 'b', pid: 20, extHostTerminalId: 'uuid'}]});
  expect(names()).toEqual(['opened', 'pid', 'opened', 'pid', 'active']);
  expect(calls[4]).toEqual(['active', 2]);
});

test('a title property renames the terminal; the app answer is forwarded', async () => {
  const {calls, h, onEvent} = setup();
  onEvent({kind: 'opened', terminal: {id: 1, name: 'a'}});
  await h('$sendProcessProperty', 1, {type: 'title', value: 'server'});
  onEvent({kind: 'rename', id: 1, name: 'server'});
  expect(calls.slice(-2)).toEqual([['terminalRename', {id: 1, name: 'server'}], ['title', 1, 'server']]);
});
