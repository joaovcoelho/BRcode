/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {
  chordFromNativeEvent,
  commandIdForKey,
  DEFAULT_KEYBINDINGS,
  mergeKeybindings,
  parseKeybindings,
} from '../keybindings';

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

test('chordFromNativeEvent maps hardware ctrl+s onto the save chord', () => {
  expect(chordFromNativeEvent({key: 's', ctrlKey: true})).toBe('ctrl+s');
  expect(chordFromNativeEvent({key: 'P', ctrlKey: true, shiftKey: true})).toBe('ctrl+shift+p');
  expect(chordFromNativeEvent({key: 'Control', ctrlKey: true})).toBe('');
});

test('hardware chords map to the editor commands', () => {
  for (const row of DEFAULT_KEYBINDINGS.slice(3)) {
    expect(commandIdForKey(row.key)).toBe(row.command);
  }
  expect(DEFAULT_KEYBINDINGS.slice(3)).toHaveLength(10);
  expect(commandIdForKey(chordFromNativeEvent({key: 'w', ctrlKey: true}))).toBe(
    'workbench.action.closeActiveEditor',
  );
  expect(commandIdForKey(chordFromNativeEvent({key: 'F', ctrlKey: true, shiftKey: true}))).toBe(
    'workbench.action.findInFiles',
  );
});

test('workspace keybindings overlay defaults', () => {
  const merged = mergeKeybindings(DEFAULT_KEYBINDINGS, [
    {key: 'ctrl+s', command: 'workbench.action.tasks.runTask'},
  ]);
  expect(commandIdForKey('ctrl+s', merged)).toBe('workbench.action.tasks.runTask');
  expect(commandIdForKey('ctrl+p', merged)).toBe('workbench.action.quickOpen');
});
