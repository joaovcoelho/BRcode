/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {chromeTokens} from '../../host/themes';
import {ActivityBar} from '../ActivityBar';
import {EditorArea} from '../shell/EditorArea';
import {TitleBar} from '../shell/TitleBar';
import {closeViewIn, NO_OPEN_VIEWS, openViewIn, selectViewIn} from '../shell/useOpenViews';
import type {ViewRow} from '../WebviewViewsPane';

let mockMonacoMounts = 0;
jest.mock('../MonacoEditor', () => ({
  MonacoEditor: () => {
    const {useEffect} = jest.requireActual('react');
    useEffect(() => {
      mockMonacoMounts += 1;
    }, []);
    return null;
  },
}));
jest.mock('../ExtWebView', () => ({ExtHostWebView: () => null, ExtWebView: () => null}));
jest.mock('../HtmlPreview', () => ({HtmlPreview: () => null}));
jest.mock('../ImagePreview', () => ({isPicture: () => false, ImagePreview: () => null}));
jest.mock('../MarkdownPreview', () => ({MarkdownPreview: () => null, usePreviewButton: () => ({inset: 0, button: null})}));
const mockMounts: string[] = [];
let mockMountCount = 0;
jest.mock('../WebviewViewsPane', () => ({
  OpenViewContent: ({view}: {view: {viewType: string}}) => {
    const {useEffect} = jest.requireActual('react');
    useEffect(() => {
      mockMountCount += 1;
      mockMounts.push(view.viewType);
      return () => mockMounts.splice(mockMounts.indexOf(view.viewType), 1);
    }, [view.viewType]);
    return null;
  },
}));
jest.mock('../DiffActions', () => ({DiffActions: ({uri}: {uri: string}) => jest.requireActual('react').createElement('answers', {uri})}));
jest.mock('../SyncStatus', () => ({SyncConflictToast: () => null}));
jest.mock('../shell/ToastStack', () => ({ToastStack: () => null}));
jest.mock('../WelcomeEditor', () => ({WelcomeEditor: () => null}));
jest.mock('../../host/extWebviews', () => ({disposeExtWebviewPanel: jest.fn()}));
jest.mock('../../host/languageFeatures', () => ({completeItems: jest.fn()}));
jest.mock('../../host/hotExit', () => ({}));

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
const CHAT: ViewRow = {viewType: 'chat.view', extensionId: 'pub.chat', title: 'Chat'};
const TREE: ViewRow = {viewType: 'tree.view', extensionId: 'pub.tree', title: 'Tree', tree: true};
const noop = jest.fn();

function mount(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

const render = (el: React.ReactElement) => mount(<SafeAreaProvider initialMetrics={METRICS}>{el}</SafeAreaProvider>);

const labels = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityLabel).map(n => n.props.accessibilityLabel);

test('activity bar keeps VS Code order, with Agent before Extensions and the Panel toggle last', () => {
  const tree = render(
    <ActivityBar landscape={false} active="explorer" sidebarOpen={false} panelOpen={false} scmCount={0} press={() => ({})} />,
  );
  expect(labels(tree)).toEqual(['Explorer', 'Search', 'Source Control', 'Agent', 'Extension Views', 'Extensions', 'Panel']);
});

describe('open view list', () => {
  test('opening a view twice yields one tab and activates it', () => {
    const once = openViewIn(NO_OPEN_VIEWS, CHAT);
    const other = openViewIn(once, TREE);
    const again = openViewIn(selectViewIn(other, null), CHAT);
    expect(again.views.map(v => v.viewType)).toEqual(['chat.view', 'tree.view']);
    expect(again.activeId).toBe('chat.view');
  });

  test('tapping a view that is open while another view tab is active focuses the tapped tab', () => {
    const both = openViewIn(openViewIn(NO_OPEN_VIEWS, CHAT), TREE);
    expect(both.activeId).toBe('tree.view');
    const refocused = openViewIn(both, CHAT);
    expect(refocused.views).toBe(both.views);
    expect(refocused.activeId).toBe('chat.view');
  });

  test('closing a view tab removes it and deactivates it only if it was active', () => {
    const both = openViewIn(openViewIn(NO_OPEN_VIEWS, CHAT), TREE);
    expect(closeViewIn(both, 'tree.view')).toEqual({views: [CHAT], activeId: null});
    expect(closeViewIn(selectViewIn(both, 'chat.view'), 'tree.view').activeId).toBe('chat.view');
  });
});

const onCloseView = jest.fn();
const onClosePanel = jest.fn();
const onSelectView = jest.fn();
const area = (overrides: Partial<React.ComponentProps<typeof EditorArea>> = {}) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <EditorArea
      tokens={chromeTokens()}
      monacoRef={{current: null}}
      tabs={[]}
      diffName={null}
      webviewPanels={[]}
      extPanelHandle={null}
      openViews={[CHAT]}
      activeViewId="chat.view"
      selectedUri={null}
      dirty={false}
      dirtyBuffers={{}}
      stale={{}}
      pinned={{}}
      error={null}
      toasts={[]}
      activeWebview={null}
      onSelectView={onSelectView}
      onCloseView={onCloseView}
      onClosePanel={onClosePanel}
      onDismissToast={noop}
      onCloseDiff={noop}
      onSelectPanel={noop}
      onOpenTab={noop}
      onCloseTab={noop}
      onCloseOthers={noop}
      onCloseToRight={noop}
      onTogglePin={noop}
      onCopyPath={noop}
      onRevealTab={noop}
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
      {...overrides}
    />
  </SafeAreaProvider>
);

describe('comparisons', () => {
  const PROPOSED = {id: 'd1', title: 'app.js (proposed)', uri: 'agentfs:/w/app.js', original: 'a', modified: 'b'};
  const answers = (tree: ReactTestRenderer.ReactTestRenderer) => tree.root.findAll(n => (n.type as unknown) === 'answers').map(n => n.props.uri);
  const closed = {openViews: [], activeViewId: null};

  test('US5-AC5: a source control comparison has no answers', () => {
    const tree = mount(area({...closed, diffName: 'app.js (Diff)', extDiffs: {list: [], onShow: noop, onClose: noop}}));
    expect(labels(tree)).toContain('Close app.js (Diff)');
    expect(answers(tree)).toEqual([]);
  });

  test("an extension's comparison has one tab, answers only while it is on screen, and closes through its own tab", () => {
    const onShow = jest.fn();
    const onClose = jest.fn();
    const shown = mount(area({...closed, diffName: PROPOSED.title, extDiffs: {list: [PROPOSED], shownId: 'd1', onShow, onClose}}));
    expect(answers(shown)).toEqual([PROPOSED.uri]);
    expect(labels(shown).filter(l => l === `Close ${PROPOSED.title}`)).toHaveLength(1);
    const behind = mount(area({extDiffs: {list: [PROPOSED], onShow, onClose}}));
    expect(answers(behind)).toEqual([]);
    ReactTestRenderer.act(() => behind.root.findByProps({accessibilityLabel: PROPOSED.title}).props.onPress());
    expect(onShow).toHaveBeenCalledWith(PROPOSED);
    ReactTestRenderer.act(() => behind.root.findByProps({accessibilityLabel: `Close ${PROPOSED.title}`}).props.onPress());
    expect(onClose).toHaveBeenCalledWith('d1');
  });
});

test("a session's tab asks the shell to close it, so the shell can ask the user", () => {
  const tree = mount(area({webviewPanels: [{handle: 'p1', title: 'Fix login'}] as never}));
  ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: 'Close Fix login'}).props.onPress());
  expect(onClosePanel).toHaveBeenCalledWith('p1');
});

describe('view tabs in the tab strip', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMounts.length = 0;
    mockMountCount = 0;
    mockMonacoMounts = 0;
  });

  test('select and Close buttons call back with the view id', () => {
    const tree = mount(area());
    ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: 'Chat'}).props.onPress());
    expect(onSelectView).toHaveBeenCalledWith('chat.view');
    ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: 'Close Chat'}).props.onPress());
    expect(onCloseView).toHaveBeenCalledWith('chat.view');
  });

  test('US1-AC3: a panel that asked to stay alive is hidden, not removed; another loads only when shown', () => {
    const panel = (handle: string, retain: boolean) => ({handle, kind: 'panel' as const, viewType: 'x', title: handle, html: '', retain});
    const webviewPanels = [panel('kept', true), panel('plain', false)];
    const layers = (t: ReactTestRenderer.ReactTestRenderer) => t.root.findAll(n => /^panel-layer-/.test(n.props.testID ?? '') && typeof n.type === 'string');
    const tree = mount(area({activeViewId: null, openViews: [], webviewPanels, extPanelHandle: 'kept'}));
    expect(layers(tree).map(l => [l.props.testID, l.props.pointerEvents])).toEqual([['panel-layer-kept', 'auto']]);
    const kept = layers(tree)[0];
    ReactTestRenderer.act(() => tree.update(area({activeViewId: null, openViews: [], webviewPanels, extPanelHandle: 'plain'})));
    expect(layers(tree)[0]).toBe(kept);
    expect(kept.props.pointerEvents).toBe('none');
    expect(tree.root.findByProps({testID: 'editor-main'}).props.pointerEvents).toBe('auto');
  });

  test('US2-AC1: the Agents Window drops the tab strip and keeps the session mounted; empty covers the editor', () => {
    const tree = mount(area());
    const layer = tree.root.findByProps({testID: 'view-layer-chat.view'});
    ReactTestRenderer.act(() => tree.update(area({agents: {empty: null}})));
    expect(tree.root.findAll(n => n.props.testID === 'tab-strip-0')).toHaveLength(0);
    expect(tree.root.findByProps({testID: 'view-layer-chat.view'})).toBe(layer);
    expect(mockMountCount).toBe(1);
    ReactTestRenderer.act(() => tree.update(area({activeViewId: null, openViews: [], agents: {empty: 'nothing here'}})));
    expect(tree.root.findByProps({testID: 'editor-main'}).props.pointerEvents).toBe('none');
  });

  test('switching to a file tab and back keeps the view mounted, hidden while inactive', () => {
    const file = {uri: 'content://f/a.ts', name: 'a.ts'};
    const layer = (t: ReactTestRenderer.ReactTestRenderer) => t.root.findByProps({testID: 'view-layer-chat.view'});
    const tree = mount(area());
    const first = layer(tree);
    expect(mockMounts).toEqual(['chat.view']);
    expect(StyleSheet.flatten(first.props.style).opacity).toBeUndefined();

    ReactTestRenderer.act(() => tree.update(area({activeViewId: null, tabs: [file], selectedUri: file.uri})));
    const hidden = StyleSheet.flatten(layer(tree).props.style);
    expect(hidden).toMatchObject({position: 'absolute', opacity: 0});
    expect(layer(tree).props.pointerEvents).toBe('none');
    expect(layer(tree).props.importantForAccessibility).toBe('no-hide-descendants');
    expect(mockMountCount).toBe(1);

    ReactTestRenderer.act(() => tree.update(area({tabs: [file], selectedUri: file.uri})));
    expect(layer(tree).props.pointerEvents).toBe('auto');
    expect(mockMountCount).toBe(1);
    expect(mockMounts).toEqual(['chat.view']);
  });

  test('activating a view tab and then the file tab again mounts the editor once and hides it meanwhile', () => {
    const file = {uri: 'content://f/a.ts', name: 'a.ts'};
    const main = (t: ReactTestRenderer.ReactTestRenderer) => t.root.findByProps({testID: 'editor-main'});
    const tree = mount(area({activeViewId: null, tabs: [file], selectedUri: file.uri}));
    expect(mockMonacoMounts).toBe(1);

    ReactTestRenderer.act(() => tree.update(area({tabs: [file], selectedUri: file.uri})));
    expect(StyleSheet.flatten(main(tree).props.style)).toMatchObject({position: 'absolute', opacity: 0});
    expect(main(tree).props.pointerEvents).toBe('none');
    expect(main(tree).props.importantForAccessibility).toBe('no-hide-descendants');

    ReactTestRenderer.act(() => tree.update(area({activeViewId: null, tabs: [file], selectedUri: file.uri})));
    expect(main(tree).props.pointerEvents).toBe('auto');
    expect(mockMonacoMounts).toBe(1);
  });

  test('closing the tab unmounts the view', () => {
    const tree = mount(area());
    ReactTestRenderer.act(() => tree.update(area({openViews: [], activeViewId: null})));
    expect(mockMounts).toEqual([]);
  });
});

describe('title bar Run button', () => {
  const run = jest.fn();
  const runCommand = jest.fn();
  const commands = {has: () => true, run: runCommand, checked: () => undefined, enabled: () => true};
  const bar = (debugStopped = false) =>
    render(
      <TitleBar
        tokens={chromeTokens()}
        workspaceName="ws"
        openFile={null}
        debugStopped={debugStopped}
        commands={commands}
        press={() => ({})}
        onPalette={noop}
        onRun={run}
        onContinueDebug={noop}
        onStopDebug={noop}
        onMenu={noop}
      />,
    );
  const runButton = (tree: ReactTestRenderer.ReactTestRenderer) => tree.root.findByProps({testID: 'run-active'});

  // The tray measures the pressed button; the mocked native view never answers on its own.
  beforeEach(() => {
    jest.clearAllMocks();
    jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default.measureInWindow.mockImplementation(
      (done: (...n: number[]) => void) => done(300, 10, 36, 44),
    );
  });

  test('tap opens the Run tray with no separate arrow; each row runs its VS Code command', () => {
    const tree = bar();
    expect(tree.root.findAll(n => n.props.name === 'chevron-down')).toHaveLength(0);
    ReactTestRenderer.act(() => runButton(tree).props.onPress());
    expect(run).not.toHaveBeenCalled();
    expect(labels(tree)).toEqual(expect.arrayContaining(['Run File', 'Start Debugging', 'Run Task...', 'Run and Debug']));
    ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: 'Start Debugging'}).props.onPress());
    expect(runCommand).toHaveBeenCalledWith('workbench.action.debug.start');
    expect(labels(tree)).not.toContain('Run File');
    ReactTestRenderer.act(() => runButton(tree).props.onPress());
    ReactTestRenderer.act(() => tree.root.findByProps({accessibilityLabel: 'Run File'}).props.onPress());
    expect(runCommand).toHaveBeenLastCalledWith('workbench.action.debug.run');
  });

  test('long press and its accessibility action run the file at once', () => {
    const tree = bar();
    expect(runButton(tree).props.accessibilityActions).toEqual([{name: 'longpress', label: 'Run File'}]);
    ReactTestRenderer.act(() => runButton(tree).props.onLongPress());
    ReactTestRenderer.act(() => runButton(tree).props.onAccessibilityAction({nativeEvent: {actionName: 'longpress'}}));
    expect(run).toHaveBeenCalledTimes(2);
  });

  test('debug controls replace Run while stopped', () => {
    const tree = bar(true);
    expect(tree.root.findAll(n => n.props.testID === 'run-active')).toHaveLength(0);
    expect(labels(tree)).toEqual(expect.arrayContaining(['Continue', 'Stop']));
  });

  test('buttons are 36 wide with a 4 dp slop each side: a 44 dp touch target', () => {
    const tree = bar();
    expect(StyleSheet.flatten(runButton(tree).props.style)).toMatchObject({width: 36, height: 44});
    expect(runButton(tree).props.hitSlop).toEqual({left: 4, right: 4});
  });
});
