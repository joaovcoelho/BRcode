/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Dimensions, ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {chromeTokens} from '../../host/themes';
import {ACTIVITY_BAR_SIZE, STATUS_BAR_HEIGHT, TAB_BAR_HEIGHT, TITLE_BAR_HEIGHT} from '../layout';
import {ActivityBar} from '../ActivityBar';
import {TitleBar} from '../shell/TitleBar';
import {useStatusEntries} from '../../services/statusEntries';
import {EditorArea} from '../shell/EditorArea';
import {StatusBar} from '../shell/StatusBar';
import {StatusItemsDialog} from '../shell/StatusItemsDialog';
import {refreshChrome} from '../shell/useChrome';
import {FileIcon} from '../FileIcon';
import * as bubble from '../overlays/bubble';

const LIGHT_TOKENS = chromeTokens('Light 2026');

let mockConfig: Record<string, unknown> = {};
let mockWorkspaceConfig: Record<string, unknown> = {};
const mockListeners = new Set<() => void>();
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string, scope?: string) =>
    scope === 'user' ? mockConfig[key] : (mockWorkspaceConfig[key] ?? mockConfig[key]),
  updateConfiguration: jest.fn(async (key: string, value: unknown) => {
    mockConfig[key] = value;
    mockListeners.forEach(l => l());
  }),
  onConfigurationChange: (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));
jest.mock('../../host/extHost', () => ({invokeMainThread: jest.fn(async () => undefined)}));
jest.mock('../../host/workbench', () => ({SHOW_PALETTE_COMMAND_ID: 'brcode.showPalette'}));
jest.mock('../SyncStatus', () => ({SyncStatus: () => null, SyncConflictToast: () => null}));
jest.mock('../MonacoEditor', () => ({MonacoEditor: () => null}));
jest.mock('../ExtWebView', () => ({ExtHostWebView: () => null, ExtWebView: () => null}));
jest.mock('../MarkdownPreview', () => {
  const {View: Box, Pressable: Button} = jest.requireActual('react-native');
  return {
    MarkdownPreview: ({group}: {group: number}) => <Box testID={`page-${group}`} />,
    usePreviewButton: (on: boolean | null, onPress: () => void) => ({
      inset: on === null ? 0 : 60,
      button: on === null ? null : <Button accessibilityLabel={on ? 'Open Source File' : 'Open Preview'} onPress={onPress} />,
    }),
  };
});
jest.mock('../HtmlPreview', () => ({HtmlPreview: () => null}));
jest.mock('../ImagePreview', () => {
  const {View: Box} = jest.requireActual('react-native');
  return {isPicture: (name: string) => name.endsWith('.png'), ImagePreview: ({group}: {group: number}) => <Box testID={`picture-${group}`} />};
});
jest.mock('../PdfPreview', () => {
  const {View: Box} = jest.requireActual('react-native');
  return {isPdfPreview: (name: string) => name.endsWith('.pdf'), PdfPreview: ({group}: {group: number}) => <Box testID={`pdf-${group}`} />};
});
jest.mock('../WebviewViewsPane', () => ({OpenViewContent: () => null}));
jest.mock('../shell/ToastStack', () => ({ToastStack: () => null}));
jest.mock('../WelcomeEditor', () => ({WelcomeEditor: () => null}));
jest.mock('../../host/extWebviews', () => ({disposeExtWebviewPanel: jest.fn()}));
jest.mock('../../host/languageFeatures', () => ({completeItems: jest.fn()}));
jest.mock('../../host/hotExit', () => ({}));

const {updateConfiguration} = jest.requireMock('../../host/configuration');
const {invokeMainThread} = jest.requireMock('../../host/extHost');

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
const noop = jest.fn();
const act = ReactTestRenderer.act;

const trees: ReactTestRenderer.ReactTestRenderer[] = [];
function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={METRICS}>{el}</SafeAreaProvider>);
  });
  trees.push(tree);
  return tree;
}

const labels = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityLabel).map(n => n.props.accessibilityLabel);
const press = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
  act(() => tree.root.findByProps({accessibilityLabel: label}).props.onPress());
const textOf = (node: ReactTestRenderer.ReactTestInstance): string => {
  const children = node.props.children;
  return (Array.isArray(children) ? children : [children]).join('');
};

// Every mocked View shares these native methods; the pressed element is 36 dp tall at y 40.
const nativeMethods = jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default;

beforeEach(() => {
  mockConfig = {};
  mockWorkspaceConfig = {};
  jest.clearAllMocks();
  act(() => refreshChrome());
  nativeMethods.measureInWindow.mockImplementation((done: (...r: number[]) => void) => done(30, 40, 100, 36));
  act(() => useStatusEntries.setState({entries: {}}));
});

afterEach(() => act(() => trees.splice(0).forEach(t => t.unmount())));

/** The texts of a tab without the file icon's glyph. */
const labelsOf = (hit: ReactTestRenderer.ReactTestInstance) => hit.findAllByType(Text).filter(t => StyleSheet.flatten(t.props.style)?.fontFamily !== 'seti');

describe('tab menu', () => {
  const A = {uri: 'brcode-saf:/ws/a.ts', name: 'a.ts'};
  const B = {uri: 'brcode-saf:/ws/b.ts', name: 'b.ts'};
  const U = {uri: 'untitled:Untitled-1', name: 'Untitled-1'};
  const handlers = {
    onCloseTab: jest.fn(),
    onCloseOthers: jest.fn(),
    onCloseToRight: jest.fn(),
    onTogglePin: jest.fn(),
    onCopyPath: jest.fn(),
    onRevealTab: jest.fn(),
    onCloseView: jest.fn(),
    onClosePanel: jest.fn(),
    onCloseDiff: jest.fn(),
  };
  const area = (over: Partial<React.ComponentProps<typeof EditorArea>> = {}) => (
    <EditorArea
      tokens={chromeTokens()}
      monacoRef={{current: null}}
      tabs={[A, B]}
      diffName={null}
      webviewPanels={[]}
      extPanelHandle={null}
      openViews={[]}
      activeViewId={null}
      selectedUri={A.uri}
      dirty={false}
      dirtyBuffers={{}}
      stale={{}}
      pinned={{}}
      error={null}
      toasts={[]}
      activeWebview={null}
      onDismissToast={noop}
      onSelectPanel={noop}
      onSelectView={noop}
      onOpenTab={noop}
      onKeepEdits={noop}
      onReloadFromDisk={noop}
      onWelcomeOpenFile={noop}
      onQuickOpen={noop}
      onNewFile={noop}
      onDirty={noop}
      onText={noop}
      onBufferText={noop}
      onCursor={noop}
      onSelection={noop}
      onToggleBreakpoint={noop}
      onFocusChange={noop}
      onReady={noop}
      onOpenConflict={noop}
      {...handlers}
      {...over}
    />
  );
  const tabHits = (tree: ReactTestRenderer.ReactTestRenderer) =>
    tree.root.findAll(n => typeof n.props.onLongPress === 'function' && !!n.props.accessibilityActions, {deep: false});
  const longPress = (tree: ReactTestRenderer.ReactTestRenderer, index: number) =>
    act(() => tabHits(tree)[index].props.onLongPress({nativeEvent: {pageX: 60}}));

  test.each([-3, 0, 2, 5])('the tab strip and its tabs keep their size at zoom level %d; the label grows to level +2', level => {
    mockConfig['window.zoomLevel'] = level;
    act(() => refreshChrome());
    const tree = render(area());
    const strip = StyleSheet.flatten(tree.root.findByProps({testID: 'tab-strip-0'}).props.style);
    expect(strip.maxHeight).toBe(TAB_BAR_HEIGHT);
    const hit = tree.root.findByProps({accessibilityLabel: 'a.ts'});
    expect(StyleSheet.flatten(hit.props.style)).toMatchObject({maxWidth: 162, minHeight: 36});
    const label = StyleSheet.flatten(labelsOf(hit)[0].props.style).fontSize;
    expect(label).toBe(Math.round(13 * Math.min(1.2 ** level, 1.44)));
  });

  test('a long press on a file tab opens the Tab menu with every row', () => {
    const tree = render(area());
    expect(labels(tree)).not.toContain('Tab menu');
    longPress(tree, 0);
    expect(labels(tree)).toEqual(
      expect.arrayContaining(['Tab menu', 'Close', 'Close Others', 'Close to the Right', 'Keep Open', 'Copy Path', 'Reveal in Explorer']),
    );
  });

  test('the menu tray opens under the tab, inside the screen', () => {
    const tree = render(area());
    longPress(tree, 0);
    expect(StyleSheet.flatten(tree.root.findByProps({accessibilityLabel: 'Tab menu'}).props.style)).toMatchObject({left: 8, top: 76});
  });

  test('the menu acts on the pressed tab, not the active one', () => {
    const tree = render(area());
    longPress(tree, 1);
    press(tree, 'Copy Path');
    expect(handlers.onCopyPath).toHaveBeenCalledWith(B.uri);
    expect(labels(tree)).not.toContain('Tab menu');
    longPress(tree, 1);
    press(tree, 'Reveal in Explorer');
    expect(handlers.onRevealTab).toHaveBeenCalledWith(B.uri);
    longPress(tree, 1);
    press(tree, 'Close Others');
    expect(handlers.onCloseOthers).toHaveBeenCalledWith(B.uri, 0);
    longPress(tree, 0);
    press(tree, 'Close to the Right');
    expect(handlers.onCloseToRight).toHaveBeenCalledWith(A.uri, 0);
    longPress(tree, 0);
    press(tree, 'Keep Open');
    expect(handlers.onTogglePin).toHaveBeenCalledWith(A.uri);
  });

  test('Close in the menu passes the dirty state of the pressed tab', () => {
    const tree = render(area({dirtyBuffers: {[B.uri]: {text: 'x', baseSize: 1, baseMtime: 1}}}));
    longPress(tree, 1);
    press(tree, 'Close');
    expect(handlers.onCloseTab).toHaveBeenCalledWith(B.uri, true, 0);
    longPress(tree, 0);
    press(tree, 'Close');
    expect(handlers.onCloseTab).toHaveBeenLastCalledWith(A.uri, false, 0);
  });

  describe('the shown tab stays in sight', () => {
    const TAB = 100;
    const BAR = 250;
    const files = Array.from({length: 8}, (_, i) => ({uri: `brcode-saf:/ws/f${i}.ts`, name: `f${i}.ts`}));
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as {scrollTo: (at: {x: number}) => void}, 'scrollTo');
    let slid = 0;
    let dirtyWidth = 0;

    // Tabs lie side by side, 100 dp each, in a bar of 250 dp.
    beforeAll(() => {
      const geometry = (proto: object, props: Record<string, (this: {props: {children: unknown}}) => number>) =>
        Object.entries(props).forEach(([name, get]) => Object.defineProperty(proto, name, {configurable: true, get}));
      geometry(View.prototype, {
        offsetLeft() {
          return order.indexOf(nameOf(this)) * TAB;
        },
        offsetWidth() {
          return TAB + dirtyWidth;
        },
      });
      geometry(ScrollView.prototype, {
        scrollLeft: () => slid,
        clientWidth: () => BAR,
        scrollWidth: () => order.length * TAB,
      });
      jest.spyOn(global, 'requestAnimationFrame').mockImplementation(run => {
        run(0);
        return 0;
      });
    });
    afterAll(() => {
      for (const [proto, name] of [[View.prototype, 'offsetLeft'], [View.prototype, 'offsetWidth'], [ScrollView.prototype, 'scrollLeft'], [ScrollView.prototype, 'clientWidth'], [ScrollView.prototype, 'scrollWidth']] as const) {
        delete (proto as unknown as Record<string, unknown>)[name];
      }
      jest.mocked(global.requestAnimationFrame).mockRestore();
    });
    beforeEach(() => {
      slid = 0;
      dirtyWidth = 0;
      order = files.map(f => f.name);
    });

    let order: string[] = [];
    const nameOf = (tab: {props: {children: unknown}}) => {
      const [hit] = tab.props.children as [{props: {accessibilityLabel: string}}];
      return hit.props.accessibilityLabel.replace(', unsaved', '');
    };
    const update = (tree: ReactTestRenderer.ReactTestRenderer, over: Partial<React.ComponentProps<typeof EditorArea>>) =>
      act(() => tree.update(<SafeAreaProvider initialMetrics={METRICS}>{area({tabs: files, ...over})}</SafeAreaProvider>));

    test('a file opened past the right end slides the bar just far enough', () => {
      const tree = render(area({tabs: files, selectedUri: files[0].uri}));
      expect(scrollTo).not.toHaveBeenCalled();
      update(tree, {selectedUri: files[7].uri});
      expect(scrollTo.mock.calls).toEqual([[{x: 8 * TAB - BAR, animated: true}]]);
    });

    test('a session opened before the files slides the bar left to it', () => {
      slid = 8 * TAB - BAR;
      const tree = render(area({tabs: files, selectedUri: files[7].uri}));
      expect(scrollTo).not.toHaveBeenCalled();
      order = ['Claude Code', ...order];
      update(tree, {selectedUri: files[7].uri, openViews: [{viewType: 'claude', title: 'Claude Code'} as never], activeViewId: 'claude'});
      expect(scrollTo.mock.calls).toEqual([[{x: 0, animated: true}]]);
    });

    test('a bar the user slid stays through typing and saving, until the file is opened again', () => {
      const tree = render(area({tabs: files, selectedUri: files[0].uri, opened: [1, 0]}));
      slid = 500;
      update(tree, {selectedUri: files[0].uri, opened: [1, 0], dirty: true});
      update(tree, {selectedUri: files[0].uri, opened: [1, 0], dirty: false});
      expect(scrollTo).not.toHaveBeenCalled();
      update(tree, {selectedUri: files[0].uri, opened: [2, 0]});
      expect(scrollTo.mock.calls).toEqual([[{x: 0, animated: true}]]);
    });

    test('the bar leaves room for the Preview button when it comes', () => {
      const M = {uri: 'brcode-saf:/ws/f1.md', name: 'f1.md'};
      order = ['f0.ts', 'f1.md', 'f2.ts'];
      slid = 0;
      const props = {tabs: [files[0], M, files[2]], preview: {on: [{}, {}] as [Record<string, true>, Record<string, true>], onShow: noop, onOpenLink: noop, onStuck: noop, onBrowser: noop}};
      const tree = render(area({...props, selectedUri: files[0].uri}));
      update(tree, {...props, selectedUri: M.uri});
      expect(scrollTo.mock.calls).toEqual([[{x: 2 * TAB - (BAR - 60), animated: true}]]);
    });

    test('a bar left past its end glides back to it', () => {
      const tree = render(area({tabs: files, selectedUri: files[7].uri}));
      scrollTo.mockClear();
      slid = 8 * TAB - BAR + 60;
      update(tree, {selectedUri: files[7].uri});
      expect(scrollTo.mock.calls).toEqual([[{x: 8 * TAB - BAR, animated: true}]]);
    });

    test('a tab in sight stays in sight when its title grows', () => {
      slid = 150;
      const tree = render(area({tabs: files, selectedUri: files[3].uri}));
      expect(scrollTo).not.toHaveBeenCalled();
      dirtyWidth = 12;
      update(tree, {selectedUri: files[3].uri, dirty: true});
      expect(scrollTo.mock.calls).toEqual([[{x: 162, animated: true}]]);
    });
  });

  test('the notice of a file changed on disk is one short row on a phone and whole where it fits', () => {
    const tree = render(area({stale: {[A.uri]: true}}));
    const texts = () => tree.root.findByProps({testID: 'stale-banner'}).findAllByType(Text).map(textOf);
    act(() => tree.root.findByProps({testID: 'part-editor'}).props.onLayout({nativeEvent: {layout: {width: 411}}}));
    expect(texts()).toEqual(['Changed on disk', 'Keep my edits', 'Reload']);
    expect(labels(tree)).toEqual(expect.arrayContaining(['This file changed on disk since your unsaved edits.', 'Reload from disk']));
    act(() => tree.root.findByProps({testID: 'part-editor'}).props.onLayout({nativeEvent: {layout: {width: 800}}}));
    expect(texts()).toEqual(['This file changed on disk since your unsaved edits.', 'Keep my edits', 'Reload from disk']);
  });

  test('a picture covers the editor of its group, with no Preview button', () => {
    const P = {uri: 'brcode-saf:/ws/shot.png', name: 'shot.png'};
    const preview = {on: [{}, {}] as [Record<string, true>, Record<string, true>], onShow: noop, onOpenLink: noop, onStuck: noop, onBrowser: noop};
    const tree = render(area({tabs: [A, P], selectedUri: P.uri, preview}));
    expect(tree.root.findAllByProps({testID: 'picture-0'}).length).toBeGreaterThan(0);
    expect(labels(tree)).not.toContain('Open Preview');
    expect(render(area({tabs: [A, P], selectedUri: A.uri, preview})).root.findAllByProps({testID: 'picture-0'})).toHaveLength(0);
  });

  test('a PDF covers the editor of its group, with no Preview button', () => {
    const P = {uri: 'brcode-saf:/ws/doc.pdf', name: 'doc.pdf'};
    const preview = {on: [{}, {}] as [Record<string, true>, Record<string, true>], onShow: noop, onOpenLink: noop, onStuck: noop, onBrowser: noop};
    const tree = render(area({tabs: [A, P], selectedUri: P.uri, preview}));
    expect(tree.root.findAllByProps({testID: 'pdf-0'}).length).toBeGreaterThan(0);
    expect(labels(tree)).not.toContain('Open Preview');
    expect(render(area({tabs: [A, P], selectedUri: A.uri, preview})).root.findAllByProps({testID: 'pdf-0'})).toHaveLength(0);
  });

  describe('Markdown preview', () => {
    const M = {uri: 'brcode-saf:/ws/README.md', name: 'README.md'};
    const preview = (over: Partial<NonNullable<React.ComponentProps<typeof EditorArea>['preview']>> = {}) => ({
      on: [{}, {}] as [Record<string, true>, Record<string, true>],
      onShow: jest.fn(),
      onOpenLink: jest.fn(), onStuck: jest.fn(), onBrowser: jest.fn(),
      ...over,
    });
    const previewed = preview({on: [{[M.uri]: true}, {}]});

    test('only a Markdown file on screen has the button', () => {
      expect(labels(render(area({preview: preview()})))).not.toContain('Open Preview');
      const shown = preview();
      const tree = render(area({tabs: [A, M], selectedUri: M.uri, preview: shown}));
      press(tree, 'Open Preview');
      expect(shown.onShow).toHaveBeenCalledWith(M.uri, 0, true);
      expect(labels(render(area({tabs: [A, M], selectedUri: M.uri, preview: preview(), activeWebview: {} as never})))).not.toContain('Open Preview');
    });

    test('a previewed tab says so and offers its source, in the bar and in its menu', () => {
      const tree = render(area({tabs: [M], selectedUri: M.uri, preview: previewed}));
      expect(labels(tree)).toEqual(expect.arrayContaining(['README.md, preview', 'Open Source File']));
      expect(tree.root.findAllByProps({testID: 'page-0'}).length).toBeGreaterThan(0);
      act(() => tree.root.findByProps({accessibilityLabel: 'README.md, preview'}).props.onLongPress({nativeEvent: {pageX: 10}}));
      act(() => tree.root.findAll(n => n.props.accessibilityLabel === 'Open Source File' && n.props.onPress).at(-1)!.props.onPress());
      expect(previewed.onShow).toHaveBeenLastCalledWith(M.uri, 0, false);
    });

    test('the page is there only while its tab is on screen', () => {
      const tree = render(area({tabs: [A, M], selectedUri: A.uri, preview: previewed}));
      expect(tree.root.findAllByProps({testID: 'page-0'})).toHaveLength(0);
    });
  });

  describe('split editor', () => {
    const second = jest.fn();
    const closeGroup = jest.fn();
    const splitUi = (over: Partial<NonNullable<React.ComponentProps<typeof EditorArea>['splitUi']>> = {}) => ({
      split: false,
      tabs1: [],
      active: [A.uri, null] as [string | null, string | null],
      fraction: 0.5,
      focused: 0 as const,
      onSplitTab: second,
      onCloseGroup: closeGroup,
      onFraction: jest.fn(),
      ...over,
    });

    test('portrait menus have no Split Editor row; code mode has it', () => {
      const portrait = render(area());
      longPress(portrait, 0);
      expect(labels(portrait)).not.toContain('Split Editor');
      const code = render(area({splitUi: splitUi()}));
      longPress(code, 0);
      expect(labels(code)).toContain('Split Editor');
      press(code, 'Split Editor');
      expect(second).toHaveBeenCalledWith(A.uri);
    });

    test('one group shows no handle and no Close group button', () => {
      const tree = render(area({splitUi: splitUi()}));
      expect(labels(tree)).not.toContain('Resize editor groups');
      expect(labels(tree)).not.toContain('Close group 1');
    });

    test('a split draws a strip per group, a handle between them and a Close group button each', () => {
      const tree = render(area({tabs: [A], splitUi: splitUi({split: true, tabs1: [B], active: [A.uri, B.uri]})}));
      act(() => tree.root.findByProps({testID: 'part-editor'}).props.onLayout({nativeEvent: {layout: {width: 1000}}}));
      expect(labels(tree)).toEqual(expect.arrayContaining(['a.ts', 'b.ts', 'Close group 1', 'Close group 2', 'Resize editor groups']));
      const handle = tree.root.findByProps({testID: 'split-resize'});
      expect(handle.props.accessibilityRole).toBe('adjustable');
      expect(handle.props.accessibilityValue).toMatchObject({min: 240, max: 1000 - 44 - 240, now: 478});
      expect(handle.props.accessibilityActions.map((a: {name: string}) => a.name)).toEqual(['increment', 'decrement']);
      expect(StyleSheet.flatten(handle.props.style)).toMatchObject({left: 478, width: 44});
    });

    test('the adjustable actions step the divider and the buttons close their group', () => {
      const ui = splitUi({split: true, tabs1: [B], active: [A.uri, B.uri]});
      const tree = render(area({tabs: [A], splitUi: ui}));
      act(() => tree.root.findByProps({testID: 'part-editor'}).props.onLayout({nativeEvent: {layout: {width: 1000}}}));
      act(() => tree.root.findByProps({testID: 'split-resize'}).props.onAccessibilityAction({nativeEvent: {actionName: 'increment'}}));
      expect(ui.onFraction).toHaveBeenCalledWith(528 / 956);
      press(tree, 'Close group 2');
      expect(closeGroup).toHaveBeenLastCalledWith(1);
      press(tree, 'Close group 1');
      expect(closeGroup).toHaveBeenLastCalledWith(0);
    });

    test('the focused strip is underlined and selected; Close group buttons are 44 dp tall', () => {
      const draw = (focused: 0 | 1) => {
        const tree = render(area({tabs: [A], splitUi: splitUi({split: true, tabs1: [B], active: [A.uri, B.uri], focused})}));
        act(() => tree.root.findByProps({testID: 'part-editor'}).props.onLayout({nativeEvent: {layout: {width: 1000}}}));
        const strip = (n: 0 | 1) => tree.root.findByProps({testID: `tab-strip-${n}`});
        return {
          selected: (n: 0 | 1) => strip(n).props.accessibilityState,
          underline: (n: 0 | 1) => StyleSheet.flatten(strip(n).props.style).borderBottomColor,
          tree,
        };
      };
      const first = draw(0);
      expect(first.selected(0)).toEqual({selected: true});
      expect(first.selected(1)).toEqual({selected: false});
      expect(first.underline(1)).toBe('transparent');
      expect(first.underline(0)).not.toBe('transparent');
      const right = draw(1);
      expect(right.selected(1)).toEqual({selected: true});
      expect(right.underline(0)).toBe('transparent');
      expect(right.underline(1)).toBe(first.underline(0));
      for (const label of ['Close group 1', 'Close group 2']) {
        const button = right.tree.root.findAllByProps({accessibilityLabel: label})[0];
        expect(StyleSheet.flatten(button.props.style).minHeight).toBe(44);
      }
    });

    test('a tab of group 1 opens and closes with group 1 and has no Split Editor row', () => {
      const openTab = jest.fn();
      const tree = render(area({tabs: [A], onOpenTab: openTab, splitUi: splitUi({split: true, tabs1: [B], active: [A.uri, B.uri]})}));
      act(() => tree.root.findByProps({testID: 'part-editor'}).props.onLayout({nativeEvent: {layout: {width: 1000}}}));
      press(tree, 'b.ts');
      expect(openTab).toHaveBeenCalledWith(B, 1);
      press(tree, 'Close b.ts');
      expect(handlers.onCloseTab).toHaveBeenLastCalledWith(B.uri, false, 1);
      const strip = tree.root.findByProps({testID: 'tab-strip-1'});
      act(() => strip.findByProps({accessibilityLabel: 'b.ts'}).props.onLongPress({nativeEvent: {pageX: 600}}));
      expect(labels(tree)).toContain('Tab menu');
      expect(labels(tree)).not.toContain('Split Editor');
      press(tree, 'Close Others');
      expect(handlers.onCloseOthers).toHaveBeenLastCalledWith(B.uri, 1);
    });
  });

  test('an untitled tab has no Copy Path or Reveal', () => {
    const tree = render(area({tabs: [U], selectedUri: U.uri}));
    longPress(tree, 0);
    expect(labels(tree)).toEqual(expect.arrayContaining(['Tab menu', 'Close', 'Close Others', 'Keep Open']));
    expect(labels(tree)).not.toContain('Copy Path');
    expect(labels(tree)).not.toContain('Reveal in Explorer');
  });

  test('a Keep Open tab shows the row checked', () => {
    const tree = render(area({pinned: {[A.uri]: true}}));
    longPress(tree, 0);
    expect(tree.root.findByProps({accessibilityLabel: 'Keep Open'}).props.accessibilityState).toEqual({disabled: false, checked: true});
    expect(tree.root.findByProps({accessibilityLabel: 'Close Others'}).props.accessibilityState).toEqual({disabled: false});
  });

  test('view and diff tabs show only Close', () => {
    const view = {viewType: 'chat.view', extensionId: 'pub.chat', title: 'Chat'};
    const tree = render(area({tabs: [], selectedUri: null, openViews: [view], diffName: 'a.ts (Diff)'}));
    longPress(tree, 0);
    expect(labels(tree)).toEqual(expect.arrayContaining(['Tab menu', 'Close']));
    expect(labels(tree)).not.toContain('Close Others');
    press(tree, 'Close');
    expect(handlers.onCloseDiff).toHaveBeenCalledTimes(1);
    longPress(tree, 1);
    expect(labels(tree)).not.toContain('Copy Path');
    press(tree, 'Close');
    expect(handlers.onCloseView).toHaveBeenCalledWith('chat.view');
  });

  test('the long press has an accessibility action of the same name', () => {
    const tree = render(area());
    const hit = tabHits(tree)[0];
    expect(hit.props.accessibilityActions).toEqual([{name: 'tabMenu', label: 'Tab menu'}]);
    act(() => hit.props.onAccessibilityAction({nativeEvent: {actionName: 'tabMenu'}}));
    expect(labels(tree)).toContain('Tab menu');
  });

  test('tab labels are capped at 20 characters; Close keeps the full name', () => {
    const long = {uri: 'brcode-saf:/ws/averylongcomponentfilename.tsx', name: 'averylongcomponentfilename.tsx'};
    const tree = render(area({tabs: [long], selectedUri: long.uri}));
    const text = tree.root.findAllByType(Text).map(textOf);
    expect(text).toContain('averylongcomp…me.tsx');
    expect(labels(tree)).toContain(`Close ${long.name}`);
  });

  test('two tabs with one name show the parent folder', () => {
    const one = {uri: 'brcode-saf:/ws/api/index.ts', name: 'index.ts'};
    const two = {uri: 'brcode-saf:/ws/ui/index.ts', name: 'index.ts'};
    const tree = render(area({tabs: [one, two], selectedUri: one.uri}));
    const text = tree.root.findAllByType(Text).map(textOf);
    expect(text).toEqual(expect.arrayContaining(['api/index.ts', 'ui/index.ts']));
    expect(labels(tree)).toEqual(expect.arrayContaining(['Close api/index.ts', 'Close ui/index.ts']));
    expect(labels(tree)).not.toContain('Close index.ts');
  });

  test('a unique name keeps Close <name>; the tab names itself, plus unsaved when dirty', () => {
    const tree = render(area({dirtyBuffers: {[B.uri]: {text: 'x', baseSize: 1, baseMtime: 1}}}));
    expect(labels(tree)).toEqual(expect.arrayContaining(['a.ts', 'b.ts, unsaved', 'Close a.ts', 'Close b.ts']));
    expect(labels(tree)).not.toContain('a.ts, unsaved');
  });

  test('the dirty dot is its own element, outside the truncated label', () => {
    const tree = render(area({dirty: true}));
    const hit = tabHits(tree)[0];
    const [label, dot] = labelsOf(hit);
    expect(label.props.numberOfLines).toBe(1);
    expect(textOf(label)).toBe('a.ts');
    expect(textOf(dot)).toBe(' •');
    expect(labelsOf(hit)).toHaveLength(2);
    expect(hit.findAllByType(FileIcon)).toHaveLength(1);
    expect(labelsOf(tabHits(tree)[1])).toHaveLength(1);
  });
});

describe('status bar', () => {
  const bar = (over: Partial<React.ComponentProps<typeof StatusBar>> = {}) => (
    <StatusBar
      tokens={chromeTokens()}
      hasFile
      line={3}
      col={7}
      dirty={false}
      wrapOn
      fontSize={14}
      lang="typescript"
      branch="main"
      onCommand={noop}
      {...over}
    />
  );
  test.each([[1280, 800, 1], [411, 914, 0]])('on a %d x %d dp screen a bubble goes above it: %d', (width, height, count) => {
    const window = {width, height, scale: 1, fontScale: 1};
    Dimensions.set({window, screen: window});
    const told = jest.spyOn(bubble, 'setBubbleObstacle');
    let tree!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(bar(), {createNodeMock: () => ({measureInWindow: (done: (...at: number[]) => void) => done(560, 770, 720, 24)})});
    });
    ReactTestRenderer.act(() => tree.root.findAllByProps({testID: 'part-status'})[0].props.onLayout());
    expect(told.mock.calls.filter(([, rect]) => rect)).toHaveLength(count);
    ReactTestRenderer.act(() => tree.unmount());
    expect(told).toHaveBeenLastCalledWith('status', null);
    told.mockRestore();
  });
  const longPress = (tree: ReactTestRenderer.ReactTestRenderer, label: string) =>
    act(() => tree.root.findByProps({accessibilityLabel: label}).props.onLongPress({nativeEvent: {pageX: 20}}));

  test('one outer horizontal ScrollView holds the items', () => {
    const tree = render(bar());
    const scrolls = tree.root.findAllByType(ScrollView);
    expect(scrolls).toHaveLength(1);
    expect(scrolls[0].props.horizontal).toBe(true);
  });

  test.each([-3, 0, 2, 5])('the bar paints with its tokens and keeps its height at zoom level %d', level => {
    mockConfig['window.zoomLevel'] = level;
    act(() => refreshChrome());
    const tree = render(bar({tokens: LIGHT_TOKENS}));
    expect(tree.root.findByProps({testID: 'part-status'}).props.style).toEqual({
      backgroundColor: LIGHT_TOKENS.status,
      height: STATUS_BAR_HEIGHT,
    });
  });

  test('an extension colour with too little contrast against the bar is dropped', () => {
    mockConfig['window.autoDetectColorScheme'] = false;
    act(() => refreshChrome());
    act(() =>
      useStatusEntries.setState({
        entries: {
          'ext.low': {id: 'ext.low', name: 'Low', text: 'Low', alignLeft: true, color: '#202122'},
          'ext.high': {id: 'ext.high', name: 'High', text: 'High', alignLeft: true, color: '#ffff00'},
        },
      }),
    );
    const tree = render(bar());
    const colorOf = (label: string) => StyleSheet.flatten(tree.root.findByProps({accessibilityLabel: label}).findByType(Text).props.style).color;
    expect(colorOf('Status: Low')).toBe(chromeTokens().statusFg);
    expect(colorOf('Status: High')).toBe('#ffff00');
  });

  test('built-in items run their command on tap', () => {
    const tree = render(bar());
    press(tree, 'Status: Ln 3, Col 7');
    expect(noop).toHaveBeenLastCalledWith('workbench.action.gotoLine');
    press(tree, 'Status: Wrap');
    expect(noop).toHaveBeenLastCalledWith('editor.action.toggleWordWrap');
    press(tree, 'Status: main');
    expect(noop).toHaveBeenLastCalledWith('brcode.showPalette');
  });

  test('a long press shows the command and Hide; Hide stores the id in user settings', () => {
    const tree = render(bar());
    longPress(tree, 'Status: Wrap');
    expect(labels(tree)).toEqual(expect.arrayContaining(['Status item menu', 'Toggle Word Wrap', 'Hide']));
    press(tree, 'Hide');
    expect(updateConfiguration).toHaveBeenCalledWith('workbench.statusBar.hidden', ['brcode.wrap'], 'user');
    expect(labels(tree)).not.toContain('Status: Wrap');
    expect(labels(tree)).toContain('Status: 14px');
  });

  test('a hidden item stays hidden after the bar is mounted again', () => {
    const first = render(bar());
    longPress(first, 'Status: 14px');
    press(first, 'Hide');
    act(() => first.unmount());
    const second = render(bar());
    expect(labels(second)).not.toContain('Status: 14px');
    expect(labels(second)).toContain('Status: Wrap');
  });

  test('the Status Bar Items checklist shows a hidden item again', () => {
    mockConfig['workbench.statusBar.hidden'] = ['brcode.wrap', 'brcode.branch'];
    const tree = render(
      <>
        {bar()}
        <StatusItemsDialog visible onClose={noop} />
      </>,
    );
    expect(labels(tree)).not.toContain('Status: Wrap');
    const row = (label: string) => tree.root.findByProps({accessibilityLabel: label});
    expect(row('Word Wrap').props.accessibilityState).toEqual({checked: false});
    expect(row('Font Size').props.accessibilityState).toEqual({checked: true});
    press(tree, 'Word Wrap');
    expect(updateConfiguration).toHaveBeenLastCalledWith('workbench.statusBar.hidden', ['brcode.branch'], 'user');
    expect(labels(tree)).toContain('Status: Wrap');
    expect(row('Word Wrap').props.accessibilityState).toEqual({checked: true});
    press(tree, 'Font Size');
    expect(updateConfiguration).toHaveBeenLastCalledWith('workbench.statusBar.hidden', ['brcode.branch', 'brcode.fontSize'], 'user');
  });

  test('extension items get the menu too, and their id is what is stored', () => {
    act(() =>
      useStatusEntries.setState({
        entries: {'ext.a': {id: 'ext.a', name: 'Lint', text: 'Lint ok', alignLeft: true, command: {id: 'lint.run'}}},
      }),
    );
    const tree = render(bar());
    longPress(tree, 'Status: Lint ok');
    expect(labels(tree)).toEqual(expect.arrayContaining(['Lint', 'Hide']));
    press(tree, 'Lint');
    expect(invokeMainThread).toHaveBeenCalledWith('executeContributedCommand', {id: 'lint.run', args: []});
    longPress(tree, 'Status: Lint ok');
    press(tree, 'Hide');
    expect(updateConfiguration).toHaveBeenCalledWith('workbench.statusBar.hidden', ['ext.a'], 'user');
    expect(labels(tree)).not.toContain('Status: Lint ok');
  });

  test('a workspace-scope hidden id is not copied into the user write', () => {
    mockConfig['workbench.statusBar.hidden'] = ['brcode.branch'];
    mockWorkspaceConfig['workbench.statusBar.hidden'] = ['brcode.branch', 'brcode.fontSize'];
    const tree = render(bar());
    expect(labels(tree)).not.toContain('Status: 14px');
    longPress(tree, 'Status: Wrap');
    press(tree, 'Hide');
    expect(updateConfiguration).toHaveBeenCalledWith('workbench.statusBar.hidden', ['brcode.branch', 'brcode.wrap'], 'user');
  });

  test('items without a file stay out of the bar', () => {
    const tree = render(bar({hasFile: false, branch: null}));
    expect(labels(tree)).toEqual(['Status: Wrap', 'Status: 14px', 'Open a Remote Window']);
  });
});

describe('title and activity bars', () => {
  const title = () => (
    <TitleBar
      tokens={chromeTokens()}
      workspaceName="ws"
      openFile={null}
      debugStopped={false}
      press={() => ({})}
      onSearch={noop}
      commands={{has: () => true, run: noop, checked: () => undefined, enabled: () => true}}
      onRun={noop}
      onContinueDebug={noop}
      onStopDebug={noop}
      onMenu={noop}
    />
  );
  const activity = (landscape = false) => (
    <ActivityBar landscape={landscape} active="explorer" sidebarOpen panelOpen={false} scmCount={3} press={() => ({})} />
  );

  test.each([-3, 0, 2, 5])('both keep their height and button size at zoom level %d', level => {
    mockConfig['window.zoomLevel'] = level;
    act(() => refreshChrome());
    const bar = StyleSheet.flatten(render(title()).root.findByProps({testID: 'part-title'}).props.style);
    expect(bar.height).toBe(TITLE_BAR_HEIGHT);
    const button = render(title()).root.findByProps({accessibilityLabel: 'Files'});
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({width: 36, height: 44});
    const rail = StyleSheet.flatten(render(activity()).root.findByProps({testID: 'part-activity'}).props.style);
    expect(rail.height).toBe(ACTIVITY_BAR_SIZE);
    const tab = render(activity()).root.findByProps({accessibilityLabel: 'Explorer'});
    expect(StyleSheet.flatten(tab.props.style)).toMatchObject({width: ACTIVITY_BAR_SIZE, height: ACTIVITY_BAR_SIZE});
  });

  test('US2-AC1 and US2-AC6: one search box, spoken with folder, file and unsaved changes, takes the place of the title and the keyboard button', () => {
    const onSearch = jest.fn();
    const long = {name: 'useThemeSettings.test.tsx', dirty: true};
    const root = render(
      <TitleBar
        tokens={chromeTokens()}
        workspaceName="payments-service-frontend"
        openFile={long}
        debugStopped
        press={() => ({})}
        onSearch={onSearch}
        commands={{has: () => true, run: noop, checked: () => undefined, enabled: () => true}}
        onRun={noop}
        onContinueDebug={noop}
        onStopDebug={noop}
        onMenu={noop}
      />,
    ).root;
    const spoken = 'Search payments-service-frontend, useThemeSettings.test.tsx, unsaved changes';
    const buttons = root.findAll(n => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string' && n.props.accessible !== false);
    expect([...new Set(buttons.map(n => n.props.accessibilityLabel))]).toEqual(['Files', spoken, 'Continue', 'Stop', 'Terminal', 'Menu']);
    expect(root.findByProps({testID: 'title-text'}).props.children).toBe('payments-service-frontend › useThemeSettings.test.tsx •');
    const box = root.findAll(n => n.props.accessibilityLabel === spoken && typeof n.props.onPress === 'function')[0];
    expect(StyleSheet.flatten(box.props.style)).toMatchObject({height: 48});
    act(() => box.props.onPress());
    expect(onSearch).toHaveBeenCalledTimes(1);
    // A sideways swipe reads the name and opens nothing.
    const at = (pageX: number) => ({nativeEvent: {pageX}});
    act(() => box.props.onPressIn(at(100)));
    act(() => box.props.onPress(at(160)));
    expect(onSearch).toHaveBeenCalledTimes(1);
    act(() => box.props.onPressIn(at(100)));
    act(() => box.props.onPress(at(103)));
    expect(onSearch).toHaveBeenCalledTimes(2);
  });

  test('the glyphs and the title grow with zoom up to level +2', () => {
    const titleSize = (level: number) => {
      mockConfig['window.zoomLevel'] = level;
      act(() => refreshChrome());
      return StyleSheet.flatten(render(title()).root.findByProps({testID: 'title-text'}).props.style).fontSize;
    };
    expect(titleSize(0)).toBe(14);
    expect(titleSize(2)).toBe(20);
    expect(titleSize(5)).toBe(20);
  });
});
