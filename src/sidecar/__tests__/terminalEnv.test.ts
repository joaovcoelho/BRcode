/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

const {terminalEnvHandlers, terminalEnvFor} = require('../terminalEnv') as {
  terminalEnvHandlers: () => Record<string, (...args: any[]) => void>;
  terminalEnvFor: (base?: Record<string, string>) => Record<string, string>;
};

const SET = 'MainThreadTerminalService.$setEnvironmentVariableCollection';
const mutator = (variable: string, value: string, type: number) => [variable, {variable, value, type}];

test('replace, append and prepend of two extensions merge in registration order', () => {
  const set = terminalEnvHandlers()[SET];
  set('a.one', false, [mutator('X', '1', 1), mutator('PATH', ':a', 2)], []);
  set('b.two', false, [mutator('PATH', 'b:', 3), mutator('X', '2', 1)], []);
  expect(terminalEnvFor({PATH: '/bin'})).toEqual({PATH: 'b:/bin:a', X: '2'});
});

test('an empty collection clears that extension', () => {
  const set = terminalEnvHandlers()[SET];
  set('a.one', false, [], []);
  set('b.two', false, undefined, []);
  expect(terminalEnvFor({PATH: '/bin'})).toEqual({PATH: '/bin'});
});
