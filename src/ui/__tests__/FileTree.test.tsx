/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {FileEntryDTO} from '../../host/files';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {EXPLORER_HEADER, copyTree, createNamed, freeName} from '../explorer';
import {chromeTokens} from '../../host/themes';
import {ExplorerActions, FileTree, guidesVisible} from '../FileTree';
import {Icon} from '../Icon';
import {GUIDE_WIDTH, guideXs, treePad} from '../TreeGuides';

let mockSetting: unknown;
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.tree.renderIndentGuides' ? mockSetting : undefined;
  },
  onConfigurationChange: () => () => {},
}));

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

test('guideXs gives one x per ancestor level, centred under that level chevron', () => {
  expect(guideXs(0)).toEqual([]);
  expect(guideXs(1)).toEqual([20]);
  expect(guideXs(2)).toEqual([20, 36]);
  expect(guideXs(3)).toEqual([20, 36, 52]);
});

test('only the none setting hides indent guides', () => {
  expect(guidesVisible('none')).toBe(false);
  expect(guidesVisible('always')).toBe(true);
  expect(guidesVisible('onHover')).toBe(true);
  expect(guidesVisible(undefined)).toBe(true);
});

describe('indent guide rows', () => {
  const NESTED: FileEntryDTO = {uri: 'file:///p/src/a.ts', name: 'a.ts', type: 'file'};
  const props = {
    childrenByUri: {[DIR.uri]: [NESTED]},
    expanded: {[DIR.uri]: true},
    onOpenFile: jest.fn(),
    onOpenDir: jest.fn(),
  };
  const guidesIn = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
    tree.root
      .findByProps({accessibilityLabel: label})
      .findAllByProps({testID: 'indent-guide'})
      .filter(node => typeof node.type === 'string');

  afterEach(() => {
    mockSetting = undefined;
  });

  const flat = (node: ReactTestRenderer.ReactTestInstance) => StyleSheet.flatten(node.props.style);

  test('a nested row draws an L connector in the theme token, a top-level row none', () => {
    const tree = render(<FileTree entries={[DIR]} {...props} />);
    expect(guidesIn(tree, 'src')).toHaveLength(0);
    const guides = guidesIn(tree, 'a.ts');
    expect(guides).toHaveLength(1);
    expect(flat(guides[0])).toMatchObject({left: guideXs(1)[0], width: GUIDE_WIDTH, bottom: '50%', backgroundColor: chromeTokens().guide});
    const tick = tree.root.findByProps({accessibilityLabel: 'a.ts'}).findAll(n => typeof n.type === 'string' && n.props.testID === 'guide-tick');
    expect(flat(tick[0])).toMatchObject({top: '50%', height: GUIDE_WIDTH, left: guideXs(1)[0], width: treePad(1) + 16 - 4 - guideXs(1)[0]});
  });

  test('a middle child runs the line through its row; a rail continues under a parent that is not last', () => {
    const SUB: FileEntryDTO = {uri: 'file:///p/src/lib', name: 'lib', type: 'directory'};
    const DEEP: FileEntryDTO = {uri: 'file:///p/src/lib/b.ts', name: 'b.ts', type: 'file'};
    const tree = render(
      <FileTree
        entries={[DIR]}
        {...props}
        childrenByUri={{[DIR.uri]: [SUB, NESTED], [SUB.uri]: [DEEP]}}
        expanded={{[DIR.uri]: true, [SUB.uri]: true}}
      />,
    );
    const [lib] = guidesIn(tree, 'lib');
    expect(flat(lib).bottom).toBe(0);
    expect(guidesIn(tree, 'b.ts').map(n => flat(n).left)).toEqual([guideXs(2)[0], guideXs(2)[1]]);
  });

  test('none hides every guide', () => {
    mockSetting = 'none';
    const tree = render(<FileTree entries={[DIR]} {...props} />);
    expect(guidesIn(tree, 'a.ts')).toHaveLength(0);
  });
});

test('collapseExpanded clears folder keys', () => {
  useWorkspaceStore.setState({expanded: {'file:///src': true}});
  useWorkspaceStore.getState().collapseExpanded();
  expect(useWorkspaceStore.getState().expanded).toEqual({});
});

describe('reveal', () => {
  const NESTED: FileEntryDTO = {uri: 'file:///p/src/a.ts', name: 'a.ts', type: 'file'};
  const rowRef = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
    tree.root.findByProps({accessibilityLabel: label}).props.ref;

  test('only the revealed nested row hands its node to onReveal', () => {
    const onReveal = jest.fn();
    const tree = render(
      <FileTree
        entries={[DIR, FILE]}
        expanded={{[DIR.uri]: true}}
        childrenByUri={{[DIR.uri]: [NESTED]}}
        onOpenFile={jest.fn()}
        onOpenDir={jest.fn()}
        revealUri={NESTED.uri}
        onReveal={onReveal}
      />,
    );
    expect(rowRef(tree, 'src')).toBeUndefined();
    expect(rowRef(tree, 'readme.md')).toBeUndefined();
    expect(rowRef(tree, 'a.ts')).toEqual(expect.any(Function));
    expect(onReveal).toHaveBeenCalledTimes(1);
    onReveal.mockClear();
    rowRef(tree, 'a.ts')(null);
    expect(onReveal).not.toHaveBeenCalled();
  });

  test('without a reveal uri no row has a ref', () => {
    const tree = render(
      <FileTree entries={[DIR, FILE]} expanded={{}} childrenByUri={{}} onOpenFile={jest.fn()} onOpenDir={jest.fn()} onReveal={jest.fn()} />,
    );
    expect(rowRef(tree, 'src')).toBeUndefined();
  });
});

test('long press reports the row and the folder that lists it', () => {
  const onLongPress = jest.fn();
  const NESTED: FileEntryDTO = {uri: 'file:///p/src/a.ts', name: 'a.ts', type: 'file'};
  const tree = render(
    <FileTree
      entries={[DIR]}
      childrenByUri={{[DIR.uri]: [NESTED]}}
      expanded={{[DIR.uri]: true}}
      onOpenFile={jest.fn()}
      onOpenDir={jest.fn()}
      rootUri="file:///p"
      onLongPress={onLongPress}
    />,
  );
  const row = (label: string) => tree.root.findAll(n => typeof n.type !== 'string' && n.props.accessibilityLabel === label && n.props.onLongPress)[0];
  ReactTestRenderer.act(() => row('a.ts').props.onLongPress({nativeEvent: {pageX: 5}}));
  ReactTestRenderer.act(() => row('src').props.onLongPress({nativeEvent: {pageX: 5}}));
  expect(onLongPress.mock.calls.map(c => [c[0].name, c[1]])).toEqual([
    ['a.ts', DIR.uri],
    ['src', 'file:///p'],
  ]);
});

test('freeName adds " copy" before the extension, then a number', () => {
  expect(freeName('a.ts', new Set(['b.ts']))).toBe('a.ts');
  expect(freeName('a.ts', new Set(['a.ts']))).toBe('a copy.ts');
  expect(freeName('a.ts', new Set(['a.ts', 'a copy.ts']))).toBe('a copy 2.ts');
  expect(freeName('Makefile', new Set(['Makefile']))).toBe('Makefile copy');
  expect(freeName('.env', new Set(['.env']))).toBe('.env copy');
});

test('copyTree copies a folder with everything in it', async () => {
  const W = 'file:///w';
  const entry = (uri: string, type: 'file' | 'directory'): FileEntryDTO =>
    ({uri, name: uri.split('/').pop()!, type}) as FileEntryDTO;
  const tree: Record<string, FileEntryDTO[]> = {
    [`${W}/src`]: [entry(`${W}/src/a.ts`, 'file'), entry(`${W}/src/sub`, 'directory')],
    [`${W}/src/sub`]: [entry(`${W}/src/sub/b.ts`, 'file')],
  };
  const made: string[] = [];
  const ops = {
    list: async (dir: string) => tree[dir] ?? [],
    mkdir: async (dir: string, name: string) => {
      made.push(`${dir}/${name}/`);
      return entry(`${dir}/${name}`, 'directory');
    },
    copyFile: async (_uri: string, dir: string, name: string) => {
      made.push(`${dir}/${name}`);
      return entry(`${dir}/${name}`, 'file');
    },
  };
  const top = await copyTree(entry(`${W}/src`, 'directory'), `${W}/lib`, 'src copy', ops);
  expect(top.uri).toBe(`${W}/lib/src copy`);
  expect(made).toEqual([
    `${W}/lib/src copy/`,
    `${W}/lib/src copy/a.ts`,
    `${W}/lib/src copy/sub/`,
    `${W}/lib/src copy/sub/b.ts`,
  ]);
});
