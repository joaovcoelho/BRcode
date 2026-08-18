/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {EDITOR_COMMANDS, filterCommands, filterFiles} from '../commands';
import type {FileEntry} from '../../services/vscode-types';

describe('commands', () => {
  test('empty query returns every command', () => {
    expect(filterCommands('', EDITOR_COMMANDS)).toEqual(EDITOR_COMMANDS);
  });

  test('filter matches title case-insensitively', () => {
    expect(filterCommands('go TO file', EDITOR_COMMANDS).map(c => c.id)).toEqual(['quickOpen']);
  });

  test('palette lists wrap and search commands', () => {
    expect(EDITOR_COMMANDS.map(c => c.id)).toEqual(
      expect.arrayContaining(['searchFiles', 'gotoLine', 'replace', 'wordWrap', 'fontUp', 'fontDown']),
    );
    expect(filterCommands('wrap', EDITOR_COMMANDS).map(c => c.id)).toEqual(['wordWrap']);
  });

  test('file filter matches basename; empty query returns all', () => {
    const files: Array<FileEntry> = [
      {name: 'App.tsx', uri: 'a', type: 'file'},
      {name: 'readme.md', uri: 'b', type: 'file'},
    ];
    expect(filterFiles('', files)).toEqual(files);
    expect(filterFiles('APP', files).map(f => f.name)).toEqual(['App.tsx']);
  });
});
