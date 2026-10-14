/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import type {FileEntryDTO} from '../../host/files';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {EXPLORER_HEADER, createNamed} from '../explorer';
import {ExplorerActions, FileTree, treePad} from '../FileTree';
import {Icon} from '../Icon';

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {getLastTreeUri: jest.fn(() => ''), hasPersistedPermission: jest.fn(() => false)},
}));
jest.mock('../../host/files', () => ({
  ...jest.requireActual('../../host/files'),
  create: jest.fn(async (_dir: string, name: string) => ({uri: `file:///p/${name}`, name, type: 'file'})),
  mkdir: jest.fn(async (_dir: string, name: string) => ({uri: `file:///p/${name}`, name, type: 'directory'})),
}));
const hostFiles = jest.requireMock('../../host/files');

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

const DIR: FileEntryDTO = {uri: 'file:///p/src', name: 'src', type: 'directory'};
const FILE: FileEntryDTO = {uri: 'file:///p/readme.md', name: 'readme.md', type: 'file'};

function rowIcons(tree: ReactTestRenderer.ReactTestRenderer, label: string): string[] {
  const row = tree.root.findByProps({accessibilityLabel: label});
  return row.findAllByType(Icon).map(i => i.props.name);
}

test('directory row renders a chevron and a folder icon, file row a file icon', () => {
  const props = {childrenByUri: {}, onOpenFile: jest.fn(), onOpenDir: jest.fn()};
  const shut = render(<FileTree entries={[DIR, FILE]} expanded={{}} {...props} />);
  expect(rowIcons(shut, 'src')).toEqual(['chevron-right', 'folder']);
  expect(rowIcons(shut, 'readme.md')).toEqual(['file']);
  const open = render(<FileTree entries={[DIR]} expanded={{[DIR.uri]: true}} {...props} />);
  expect(rowIcons(open, 'src')).toEqual(['chevron-down', 'folder-opened']);
});

test('the new-folder header action asks for a folder, and the folder prompt calls mkdir, not create', async () => {
  const onNew = jest.fn();
  const tree = render(<ExplorerActions onNew={onNew} onCollapse={jest.fn()} onRefresh={jest.fn()} />);
  tree.root.findByProps({testID: EXPLORER_HEADER.newFolder}).props.onPress();
  expect(onNew).toHaveBeenLastCalledWith('folder');
  tree.root.findByProps({testID: EXPLORER_HEADER.newFile}).props.onPress();
  expect(onNew).toHaveBeenLastCalledWith('file');
  // New file and new folder must not share a glyph (the ＋/▣ confusion that made `python-folder` a file).
  const glyph = (id: string) => tree.root.findByProps({testID: id}).findByType(Icon).props.name;
  expect(glyph(EXPLORER_HEADER.newFolder)).toBe('new-folder');
  expect(glyph(EXPLORER_HEADER.newFile)).toBe('new-file');

  const entry = await createNamed('folder', 'file:///p', 'pkg');
  expect(hostFiles.mkdir).toHaveBeenCalledWith('file:///p', 'pkg');
  expect(hostFiles.create).not.toHaveBeenCalled();
  expect(entry.type).toBe('directory');
  await createNamed('file', 'file:///p', 'a.py');
  expect(hostFiles.create).toHaveBeenCalledWith('file:///p', 'a.py');
});

test('directory children indent under the parent', () => {
  expect(treePad(1)).toBeGreaterThan(treePad(0));
});

test('collapseExpanded clears folder keys', () => {
  useWorkspaceStore.setState({expanded: {'file:///src': true}});
  useWorkspaceStore.getState().collapseExpanded();
  expect(useWorkspaceStore.getState().expanded).toEqual({});
});
