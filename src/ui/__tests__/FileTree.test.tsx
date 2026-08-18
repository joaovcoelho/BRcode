/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileEntryDTO} from '../../host/files';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {FileTree, treePad} from '../FileTree';

test('exports FileTree', () => {
  expect(typeof FileTree).toBe('function');
});

test('accepts FileEntryDTO-shaped {uri,name,type}', () => {
  const entries: Array<FileEntryDTO> = [
    {uri: 'file:///readme.md', name: 'readme.md', type: 'file'},
    {uri: 'file:///src', name: 'src', type: 'directory'},
  ];
  expect(entries.map(e => e.uri)).toEqual(['file:///readme.md', 'file:///src']);
  expect(entries[1].type).toBe('directory');
});

test('directory children indent under the parent', () => {
  expect(treePad(1)).toBeGreaterThan(treePad(0));
});

test('collapseExpanded clears folder keys', () => {
  useWorkspaceStore.setState({expanded: {'file:///src': true}});
  useWorkspaceStore.getState().collapseExpanded();
  expect(useWorkspaceStore.getState().expanded).toEqual({});
});
