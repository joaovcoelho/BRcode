/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {EDITOR_COMMANDS, filterCommands, filterFiles} from '../commands';
import type {FileEntry} from '../../services/vscode-types';

describe('commands', () => {
  const sample: Array<{id: string; title: string}> = [
    {id: 'workbench.action.files.save', title: 'Save'},
    {id: 'workbench.action.quickOpen', title: 'Go to File'},
    {id: 'workbench.action.findInFiles', title: 'Search in Files'},
    {id: 'workbench.action.gotoLine', title: 'Go to Line'},
    {id: 'editor.action.startFindReplaceAction', title: 'Replace'},
    {id: 'editor.action.toggleWordWrap', title: 'Toggle Word Wrap'},
    {id: 'editor.action.fontZoomIn', title: 'Increase Font Size'},
    {id: 'editor.action.fontZoomOut', title: 'Decrease Font Size'},
  ];

  test('empty query returns every command', () => {
    expect(filterCommands('', sample)).toEqual(sample);
  });

  test('filter matches title case-insensitively', () => {
    expect(filterCommands('go TO file', sample).map(c => c.id)).toEqual([
      'workbench.action.quickOpen',
    ]);
  });

  test('filter matches wrap and search titles', () => {
    expect(filterCommands('wrap', sample).map(c => c.id)).toEqual([
      'editor.action.toggleWordWrap',
    ]);
    expect(filterCommands('search', sample).map(c => c.id)).toEqual([
      'workbench.action.findInFiles',
    ]);
  });

  test('file filter matches basename; empty query returns all', () => {
    const files: Array<FileEntry> = [
      {name: 'App.tsx', uri: 'a', type: 'file'},
      {name: 'readme.md', uri: 'b', type: 'file'},
    ];
    expect(filterFiles('', files)).toEqual(files);
    expect(filterFiles('APP', files).map(f => f.name)).toEqual(['App.tsx']);
  });

  test('boot set is Save only', () => {
    expect(EDITOR_COMMANDS).toEqual([{id: 'workbench.action.files.save', title: 'Save'}]);
  });
});
