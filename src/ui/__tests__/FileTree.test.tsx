/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Profiler} from 'react';
import {Animated, StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {FileEntryDTO} from '../../host/files';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {EXPLORER_HEADER, copyTree, createNamed, freeName} from '../explorer';
import {chromeTokens} from '../../host/themes';
import {ExplorerActions, FileTree} from '../FileTree';
import {FileIcon} from '../FileIcon';
import {Icon} from '../Icon';
import {fileIcon} from '../fileIcons';
import {guideX, treePad} from '../TreeGuides';
import type {TreeLines} from '../useTreeLines';

const REST: TreeLines = {mode: 'onHover', others: new Animated.Value(0)};

jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return undefined;
  },
  onConfigurationChange: () => () => {},
}));

// Every row asks for its colour once per draw.
jest.mock('../TreeRow', () => ({...jest.requireActual('../TreeRow'), rowColor: jest.fn(jest.requireActual('../TreeRow').rowColor)}));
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
  return [...row.findAllByType(Icon).map(i => i.props.name), ...row.findAllByType(FileIcon).map(() => 'file')];
}

test('US1-AC7: a folder row has its arrow and no folder icon, a file row its file icon', () => {
  const props = {childrenByUri: {}, onOpenFile: jest.fn(), onOpenDir: jest.fn()};
  const shut = render(<FileTree lines={REST} entries={[DIR, FILE]} expanded={{}} {...props} />);
  expect(rowIcons(shut, 'src')).toEqual(['chevron-right']);
  expect(rowIcons(shut, 'readme.md')).toEqual(['file']);
  const open = render(<FileTree lines={REST} entries={[DIR]} expanded={{[DIR.uri]: true}} {...props} />);
  expect(rowIcons(open, 'src')).toEqual(['chevron-down']);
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

test('a line is under the middle of its folder\'s arrow', () => {
  expect([1, 2, 3].map(depth => guideX(depth))).toEqual([20, 28, 36]);
});

describe('tree lines and the current row', () => {
  const at = (path: string, type: 'file' | 'directory' = 'file'): FileEntryDTO => ({uri: `file:///p/${path}`, name: path.split('/').pop()!, type});
  const SRC = at('src', 'directory');
  const UI = at('src/ui', 'directory');
  const SHELL = at('src/ui/shell', 'directory');
  const ASSETS = at('src/assets', 'directory');
  const README = at('README.md');
  const childrenByUri = {
    [SRC.uri]: [ASSETS, UI],
    [ASSETS.uri]: [],
    [UI.uri]: [SHELL, at('src/ui/FileTree.tsx'), at('src/ui/TreeGuides.tsx')],
    [SHELL.uri]: [at('src/ui/shell/DropTray.tsx')],
  };
  const ALL_OPEN = {[SRC.uri]: true, [UI.uri]: true, [SHELL.uri]: true, [ASSETS.uri]: true};
  const tree = (currentUri: string | null, expanded: Record<string, boolean> = ALL_OPEN, lines = REST) =>
    render(<FileTree lines={lines} entries={[SRC, README]} expanded={expanded} childrenByUri={childrenByUri} currentUri={currentUri} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />);
  const flat = (node: ReactTestRenderer.ReactTestInstance) => StyleSheet.flatten(node.props.style);
  const hosts = (root: ReactTestRenderer.ReactTestInstance, testID: string) => root.findAll(n => typeof n.type === 'string' && n.props.testID === testID);
  const row = (t: ReactTestRenderer.ReactTestRenderer, name: string) => t.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityLabel === name)[0];
  /** The lines beside a row, outermost first: each open folder draws one over the view that holds its rows. */
  const lines = (t: ReactTestRenderer.ReactTestRenderer, name: string) => {
    const found: ReactTestRenderer.ReactTestInstance[] = [];
    for (let level = row(t, name).parent; level; level = level.parent) {
      if (typeof level.type === 'string') {
        found.unshift(...level.children.flatMap(c => (typeof c !== 'string' && c.findAllByType(Icon).length + c.findAllByType(FileIcon).length === 0 ? hosts(c, 'indent-guide') : [])));
      }
    }
    const {guide} = chromeTokens();
    return found.map(flat).map(({opacity = 1, ...l}) => ({...l, opacity: l.backgroundColor === guide ? 1 : 0.4, visible: opacity}));
  };
  /** Per row, the strength of its lines from the outermost folder in. */
  const strengths = (t: ReactTestRenderer.ReactTestRenderer) =>
    Object.fromEntries(['src', 'assets', 'ui', 'shell', 'DropTray.tsx', 'FileTree.tsx', 'TreeGuides.tsx', 'README.md'].filter(n => row(t, n)).map(n => [n, lines(t, n).map(l => l.opacity)]));
  const currentRows = (t: ReactTestRenderer.ReactTestRenderer) =>
    t.root
      .findAll(n => typeof n.type === 'string' && !!n.props.accessibilityLabel && hosts(n, 'row-box').length > 0)
      .map(n => [n.props.accessibilityLabel, n.props.accessibilityState.selected]);

  test('US1-AC1: one full height line per folder, also on the last item, and no horizontal stroke', () => {
    const t = tree(null);
    const last = lines(t, 'TreeGuides.tsx');
    expect(last.map(l => l.left)).toEqual([20, 28]);
    last.forEach(l => expect(l).toMatchObject({top: 0, bottom: 0, width: 1}));
    expect(lines(t, 'ui')).toHaveLength(1);
    expect(lines(t, 'src')).toHaveLength(0);
    expect(hosts(t.root, 'guide-tick')).toHaveLength(0);
  });

  test('US1-AC4: "none" draws no line, not even a bright one, and levels stay 8 dp apart', () => {
    const t = tree(at('src/ui/FileTree.tsx').uri, ALL_OPEN, {...REST, mode: 'none'});
    expect(hosts(t.root, 'indent-guide')).toHaveLength(0);
    expect(['src', 'ui', 'shell', 'DropTray.tsx'].map(n => flat(row(t, n)).paddingLeft)).toEqual([12, 20, 28, 36]);
  });

  /** Where a row starts: its first drawn thing after the lines, at the row's left padding. */
  const start = (t: ReactTestRenderer.ReactTestRenderer, name: string) => {
    return [flat(row(t, name)).paddingLeft, rowIcons(t, name)[0]];
  };

  test("US1-AC6: a file inside a folder starts one level in, a file after it in the column of the folder's arrow", () => {
    const FOLDER = at('Folder content', 'directory');
    const INSIDE = at('Folder content/Another-file.js');
    const t = render(
      <FileTree lines={REST} entries={[FOLDER, at('test-python.py')]} expanded={{[FOLDER.uri]: true}} childrenByUri={{[FOLDER.uri]: [INSIDE]}} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />,
    );
    expect(start(t, 'Folder content')).toEqual([12, 'chevron-down']);
    expect(start(t, 'test-python.py')).toEqual([12, 'file']);
    expect(start(t, 'Another-file.js')).toEqual([20, 'file']);
    expect([lines(t, 'test-python.py').length, lines(t, 'Another-file.js').length]).toEqual([0, 1]);
  });

  test('US1-AC7: a folder says whether it is open', () => {
    const t = tree(null, {[SRC.uri]: true});
    expect(['src', 'ui'].map(n => row(t, n).props.accessibilityState.expanded)).toEqual([true, false]);
  });

  test('US1-AC8: an empty open folder has an arrow down, no rows and no line on the file after it', () => {
    const t = render(<FileTree lines={REST} entries={[ASSETS, README]} expanded={{[ASSETS.uri]: true}} childrenByUri={{[ASSETS.uri]: []}} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />);
    expect(start(t, 'assets')).toEqual([12, 'chevron-down']);
    expect(start(t, 'README.md')).toEqual([12, 'file']);
    expect(hosts(t.root, 'indent-guide')).toHaveLength(0);
  });

  test('US1-AC9: a closed folder and the file next to it start in the same column with the same line', () => {
    const t = render(
      <FileTree lines={REST} entries={[UI]} expanded={{[UI.uri]: true}} childrenByUri={childrenByUri} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />,
    );
    expect(start(t, 'shell')).toEqual([20, 'chevron-right']);
    expect(start(t, 'FileTree.tsx')).toEqual([20, 'file']);
    expect([lines(t, 'shell').length, lines(t, 'FileTree.tsx').length]).toEqual([1, 1]);
  });

  test('US2-AC1: the open file has the background and the line of its folder is the bright one', () => {
    const t = tree(at('src/ui/FileTree.tsx').uri);
    expect(currentRows(t)).toEqual([['FileTree.tsx', true]]);
    expect(strengths(t)).toEqual({
      src: [],
      assets: [0.4],
      ui: [0.4],
      shell: [0.4, 1],
      'DropTray.tsx': [0.4, 1, 0.4],
      'FileTree.tsx': [0.4, 1],
      'TreeGuides.tsx': [0.4, 1],
      'README.md': [],
    });
  });

  test('US2-AC3: an open folder lights its own line; closed, the line of the folder that holds it', () => {
    const open = tree(SHELL.uri);
    expect(currentRows(open)).toEqual([['shell', true]]);
    expect(lines(open, 'DropTray.tsx').map(l => l.opacity)).toEqual([0.4, 0.4, 1]);
    const closed = tree(SHELL.uri, {...ALL_OPEN, [SHELL.uri]: false});
    expect(currentRows(closed)).toEqual([['shell', true]]);
    expect(lines(closed, 'shell').map(l => l.opacity)).toEqual([0.4, 1]);
  });

  test('US2-AC4: a file at the top level has the background and no line is bright', () => {
    const t = tree(README.uri);
    expect(currentRows(t)).toEqual([['README.md', true]]);
    expect(Object.values(strengths(t)).flat()).not.toContain(1);
  });

  test('US2-AC5: a file inside a closed folder marks no row and lights no line', () => {
    const t = tree(at('src/ui/FileTree.tsx').uri, {[SRC.uri]: true, [ASSETS.uri]: true});
    expect(row(t, 'FileTree.tsx')).toBeUndefined();
    expect(currentRows(t)).toEqual([]);
    expect(Object.values(strengths(t)).flat()).not.toContain(1);
  });

  test('a tap redraws only the rows that change, also when the handlers are new', () => {
    const drawn = jest.requireMock('../TreeRow').rowColor as jest.Mock;
    const el = (currentUri: string) => (
      <FileTree lines={REST} entries={[SRC, README]} expanded={ALL_OPEN} childrenByUri={childrenByUri} currentUri={currentUri} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />
    );
    const t = render(el(SHELL.uri));
    drawn.mockClear();
    ReactTestRenderer.act(() => t.update(el(README.uri)));
    expect(currentRows(t)).toEqual([['README.md', true]]);
    expect(drawn).toHaveBeenCalledTimes(2);
  });

  test('a folder with 300 files shows its first rows at once and the rest right after', () => {
    const drawn = jest.requireMock('../TreeRow').rowColor as jest.Mock;
    drawn.mockClear();
    const drawnAtCommit: number[] = [];
    const files = Array.from({length: 300}, (_, i) => at(`src/file-${i}.ts`));
    const t = render(
      <Profiler id="tree" onRender={() => drawnAtCommit.push(drawn.mock.calls.length)}>
        <FileTree lines={REST} entries={[SRC]} expanded={{[SRC.uri]: true}} childrenByUri={{[SRC.uri]: files}} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />
      </Profiler>,
    );
    expect(drawnAtCommit).toEqual([41, 301]);
    expect(row(t, 'file-299.ts')).toBeDefined();
  });

  test('a tapped folder has the background before it opens, and gives it up to the next current row', () => {
    jest.useFakeTimers();
    const onOpenDir = jest.fn();
    const el = (currentUri: string) => (
      <FileTree lines={REST} entries={[SRC, README]} expanded={{}} childrenByUri={{}} currentUri={currentUri} onOpenFile={jest.fn()} onOpenDir={onOpenDir} />
    );
    const t = render(el(README.uri));
    ReactTestRenderer.act(() => t.root.findByProps({accessibilityLabel: 'src'}).props.onPress());
    expect(currentRows(t)).toEqual([['src', true]]);
    expect(onOpenDir).not.toHaveBeenCalled();
    ReactTestRenderer.act(() => jest.runAllTimers());
    expect(onOpenDir).toHaveBeenCalledWith(SRC);
    ReactTestRenderer.act(() => t.update(el(SRC.uri)));
    ReactTestRenderer.act(() => t.update(el(README.uri)));
    expect(currentRows(t)).toEqual([['README.md', true]]);
    jest.useRealTimers();
  });

  test('a row calls the handlers of the last render', () => {
    const [first, last] = [jest.fn(), jest.fn()];
    const el = (onOpenFile: jest.Mock) => <FileTree lines={REST} entries={[README]} expanded={{}} childrenByUri={{}} onOpenFile={onOpenFile} onOpenDir={jest.fn()} />;
    const t = render(el(first));
    ReactTestRenderer.act(() => t.update(el(last)));
    ReactTestRenderer.act(() => t.root.findByProps({accessibilityLabel: 'README.md'}).props.onPress());
    expect([first.mock.calls.length, last.mock.calls.length]).toEqual([0, 1]);
  });

  test('US3-AC1: at rest only the line of the current folder shows', () => {
    const t = tree(at('src/ui/FileTree.tsx').uri);
    expect(lines(t, 'DropTray.tsx').map(l => l.visible)).toEqual([0, 1, 0]);
  });

  test('US3-AC4: a file at the top level leaves no line at rest, and a finger on the list shows them all dim', () => {
    const others = new Animated.Value(0);
    expect(lines(tree(README.uri, ALL_OPEN, {mode: 'onHover', others}), 'DropTray.tsx').map(l => l.visible)).toEqual([0, 0, 0]);
    others.setValue(1);
    expect(lines(tree(README.uri, ALL_OPEN, {mode: 'onHover', others}), 'DropTray.tsx').map(l => [l.visible, l.opacity])).toEqual([[1, 0.4], [1, 0.4], [1, 0.4]]);
  });

  const box = (t: ReactTestRenderer.ReactTestRenderer, name: string) => flat(hosts(row(t, name), 'row-box')[0]);

  test('US2-AC1: a tapped row has the focused colour, inset and rounded', () => {
    const t = tree(README.uri);
    ReactTestRenderer.act(() => t.root.findByProps({accessibilityLabel: 'README.md'}).props.onPress());
    expect(box(t, 'README.md')).toMatchObject({left: 4, right: 4, borderRadius: 4, backgroundColor: chromeTokens().rowFocused});
  });

  test('US2-AC2: a file that came on screen another way has the unfocused colour, also after a tap and another file', () => {
    const el = (currentUri: string) => (
      <FileTree lines={REST} entries={[SRC, README]} expanded={{}} childrenByUri={{}} currentUri={currentUri} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />
    );
    const t = render(el(README.uri));
    expect(box(t, 'README.md')).toMatchObject({left: 4, right: 4, borderRadius: 4, backgroundColor: '#2c2d2e'});
    ReactTestRenderer.act(() => t.root.findByProps({accessibilityLabel: 'README.md'}).props.onPress());
    expect(box(t, 'README.md').backgroundColor).toBe(chromeTokens().rowFocused);
    ReactTestRenderer.act(() => t.update(el(SRC.uri)));
    ReactTestRenderer.act(() => t.update(el(README.uri)));
    expect(box(t, 'README.md').backgroundColor).toBe('#2c2d2e');
  });

  test('US5-AC1, AC2, AC4: a file has its VS Code icon, an unknown one the default, a folder none', () => {
    const t = render(
      <FileTree lines={REST} entries={[SRC, at('main.py'), at('notes.xyz123')]} expanded={{}} childrenByUri={{}} onOpenFile={jest.fn()} onOpenDir={jest.fn()} />,
    );
    const glyph = (name: string) => t.root.findByProps({accessibilityLabel: name}).findAll(n => typeof n.type === 'string' && flat(n)?.fontFamily === 'seti').map(n => n.props.children);
    expect(glyph('main.py')).toEqual([fileIcon('main.py', false).glyph]);
    expect(glyph('notes.xyz123')).toEqual([fileIcon('anything', false).glyph]);
    expect(glyph('src')).toEqual([]);
  });

  test('US2-AC6: an empty folder has the background and the line of the folder that holds it is bright', () => {
    const t = tree(ASSETS.uri);
    expect(currentRows(t)).toEqual([['assets', true]]);
    expect(lines(t, 'assets').map(l => l.opacity)).toEqual([1]);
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
      <FileTree lines={REST}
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

  test('a row past the first ones of a long folder is revealed too', () => {
    const files: FileEntryDTO[] = Array.from({length: 300}, (_, i) => ({uri: `${DIR.uri}/${i}`, name: `${i}.ts`, type: 'file'}));
    const onReveal = jest.fn();
    render(
      <FileTree lines={REST} entries={[DIR]} expanded={{[DIR.uri]: true}} childrenByUri={{[DIR.uri]: files}} onOpenFile={jest.fn()} onOpenDir={jest.fn()} revealUri={files[250].uri} onReveal={onReveal} />,
    );
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  test('without a reveal uri no row has a ref', () => {
    const tree = render(
      <FileTree lines={REST} entries={[DIR, FILE]} expanded={{}} childrenByUri={{}} onOpenFile={jest.fn()} onOpenDir={jest.fn()} onReveal={jest.fn()} />,
    );
    expect(rowRef(tree, 'src')).toBeUndefined();
  });
});

test('long press reports the row and the folder that lists it', () => {
  const onLongPress = jest.fn();
  const NESTED: FileEntryDTO = {uri: 'file:///p/src/a.ts', name: 'a.ts', type: 'file'};
  const tree = render(
    <FileTree lines={REST}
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
