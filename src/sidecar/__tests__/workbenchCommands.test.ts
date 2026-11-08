/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {workbenchCommands, viewCommandIds} = require('../workbenchCommands') as {
  workbenchCommands: (
    registry: {registerCommand: (id: string, handler: (...args: any[]) => unknown) => {dispose(): void}},
    ask: (name: string, args: unknown, timeoutMs: number) => Promise<unknown>,
    stringifyUris: (value: unknown) => unknown,
  ) => {add(id: string, extension: unknown): void; remove(id: string): void};
  viewCommandIds: (extension: unknown) => string[];
};

function setup() {
  const handlers = new Map<string, (...args: any[]) => unknown>();
  const registry = {
    registerCommand: jest.fn((id: string, handler: (...args: any[]) => unknown) => {
      handlers.set(id, handler);
      return {dispose: () => handlers.delete(id)};
    }),
  };
  const ask = jest.fn(() => Promise.resolve('answer'));
  const api = workbenchCommands(registry, ask, value => ({text: value}));
  return {handlers, ask, api};
}

test('_setContext sends the converted value to the app and resolves undefined', async () => {
  const {handlers, ask} = setup();
  await expect(handlers.get('_setContext')!({}, 'codex.on', {a: 1})).resolves.toBeUndefined();
  expect(ask).toHaveBeenCalledWith('setContext', {key: 'codex.on', value: {text: {a: 1}}}, 10_000);
});

test.each([
  '_workbench.open',
  'vscode.open',
  '_workbench.openWith',
  '_workbench.diff',
  'workbench.action.openSettings',
  'workbench.action.reloadWindow',
  'workbench.action.showCommands',
])('%s forwards its id and arguments to the app', async id => {
  const {handlers, ask} = setup();
  await expect(handlers.get(id)!({}, 'a', 2)).resolves.toBeUndefined();
  expect(ask).toHaveBeenCalledWith('workbenchCommand', {id, args: {text: ['a', 2]}}, 10_000);
});

test('a no-op command resolves undefined and does not ask the app', () => {
  const {handlers, ask} = setup();
  expect(handlers.get('revealFileInOS')!({}, 'x')).toBeUndefined();
  expect(handlers.has('unknown.command')).toBe(false);
  expect(ask).not.toHaveBeenCalled();
});

test('view and container commands follow the extension contributions', async () => {
  const extension = {
    contributes: {
      viewsContainers: {activitybar: [{id: 'codex'}]},
      views: {codex: [{id: 'codex.chat'}]},
    },
  };
  expect(viewCommandIds(extension)).toEqual(['workbench.view.extension.codex', 'codex.chat.focus']);
  const {handlers, ask, api} = setup();
  api.add('openai.chatgpt', extension);
  await handlers.get('codex.chat.focus')!({});
  expect(ask).toHaveBeenCalledWith('workbenchCommand', {id: 'codex.chat.focus', args: {text: []}}, 10_000);
  api.remove('openai.chatgpt');
  expect(handlers.has('codex.chat.focus')).toBe(false);
});
