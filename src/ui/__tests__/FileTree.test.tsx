/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileEntryDTO} from '../../host/files';
import {FileTree} from '../FileTree';

test('exports FileTree', () => {
  expect(typeof FileTree).toBe('function');
});

test('accepts FileEntryDTO-shaped {uri,name,type}', () => {
  const entries: Array<FileEntryDTO> = [
    {uri: 'file:///readme.md', name: 'readme.md', type: 'file'},
    {uri: 'file:///src', name: 'src', type: 'directory'},
  ];
  expect(entries.map(e => e.uri)).toEqual(['file:///readme.md', 'file:///src']);
});
