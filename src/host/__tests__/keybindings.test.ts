/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {commandIdForKey, DEFAULT_KEYBINDINGS, parseKeybindings} from '../keybindings';

test('missing keybindings.json uses portrait defaults', () => {
  expect(commandIdForKey('ctrl+s')).toBe('workbench.action.files.save');
  expect(commandIdForKey('CTRL+P', DEFAULT_KEYBINDINGS)).toBe('workbench.action.quickOpen');
});

test('user keybindings.json maps a chord onto a C-CMD id', () => {
  const bindings = parseKeybindings(
    JSON.stringify([{key: 'ctrl+e', command: 'workbench.action.tasks.runTask'}]),
  );
  expect(commandIdForKey('ctrl+e', bindings)).toBe('workbench.action.tasks.runTask');
  expect(parseKeybindings('{not json')).toEqual([]);
});
