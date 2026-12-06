/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {statusBarHandlers} = require('../statusBar') as {
  statusBarHandlers: (emit: (msg: Record<string, unknown>) => void) => Record<string, (...args: any[]) => unknown>;
};

function setup() {
  const emit = jest.fn();
  return {emit, h: statusBarHandlers(emit)};
}

const set = (h: ReturnType<typeof setup>['h'], over: {tooltip?: unknown; command?: unknown; background?: unknown} = {}) =>
  h['MainThreadStatusBar.$setEntry'](
    'e1', 'pub.ext.item', 'pub.ext', 'Item', '$(sync) Go', over.tooltip, false, over.command, {id: 'statusBar.foreground'}, over.background, true, 5, {label: 'Go label'},
  );

test('a set entry becomes a statusEntry event with the fields the app needs', () => {
  const {emit, h} = setup();
  set(h, {tooltip: 'tip', command: {id: 'x.run', arguments: [1, 'a']}, background: {id: 'statusBarItem.errorBackground'}});
  expect(emit).toHaveBeenCalledWith({
    type: 'statusEntry',
    entry: {
      id: 'e1', extensionId: 'pub.ext', name: 'Item', text: '$(sync) Go', tooltip: 'tip',
      command: {id: 'x.run', arguments: [1, 'a']}, color: {id: 'statusBar.foreground'},
      backgroundColor: 'statusBarItem.errorBackground', ariaLabel: 'Go label', alignLeft: true, priority: 5,
    },
  });
});

test('a markdown tooltip is sent as its value text', () => {
  const {emit, h} = setup();
  set(h, {tooltip: {value: '**md**', isTrusted: true}});
  expect(emit.mock.calls[0][0].entry.tooltip).toBe('**md**');
});

test('command arguments that cannot be serialized are dropped, the id stays', () => {
  const {emit, h} = setup();
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  set(h, {command: {id: 'x.run', arguments: [loop]}});
  expect(emit.mock.calls[0][0].entry.command).toEqual({id: 'x.run', arguments: undefined});
});

test('a dispose becomes a statusEntryDispose event', () => {
  const {emit, h} = setup();
  h['MainThreadStatusBar.$disposeEntry']('e1');
  expect(emit).toHaveBeenCalledWith({type: 'statusEntryDispose', id: 'e1'});
});
