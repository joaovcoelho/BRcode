/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {chromeTokens} from '../../host/themes';
import {ActivityBar} from '../ActivityBar';
import {clampPanelHeight, PANEL_MIN_HEIGHT} from '../layout';
import {
  SASH_GUTTER,
  clampSidebarWidth,
  rememberSidebarWidth,
  sessionSidebarWidth,
  stepWidth,
} from '../overlays/drawerGestures';
import {PanelArea, PanelHandle, stepPanelHeight} from '../shell/PanelArea';
import {SidebarPane} from '../shell/SidebarPane';

jest.mock('../ExtensionsView', () => ({ExtensionsView: () => null}));
jest.mock('../FileTree', () => ({ExplorerActions: () => null, FileTree: () => null}));
jest.mock('../ScmView', () => ({ScmView: () => null}));
jest.mock('../AgentPane', () => ({AgentPane: () => null}));
jest.mock('../WebviewViewsPane', () => ({RestartExtHostAction: () => null, WebviewViewsPane: () => null}));

let mockHostMounts = 0;
let mockHostUnmounts = 0;
jest.mock('../panelHost', () => ({
  PanelHost: () => {
    const {useEffect} = jest.requireActual('react');
    useEffect(() => {
      mockHostMounts += 1;
      return () => {
        mockHostUnmounts += 1;
      };
    }, []);
    return null;
  },
}));

type HostProps = Omit<React.ComponentProps<typeof PanelArea>, 'tokens' | 'panelOpen' | 'panelHeight' | 'hostOpen'>;
type PanHandlers = React.ComponentProps<typeof PanelHandle>['panHandlers'];

const WINDOW_WIDTH = 750;
const DEFAULT_WIDTH = Math.floor(WINDOW_WIDTH * 0.36);
const STEP = Math.round(WINDOW_WIDTH * 0.05);
const noop = jest.fn();

function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

function sidebar(landscape: boolean, sidebarOpen: boolean, onClose = noop) {
  return (
    <SidebarPane
      onCloseView={() => {}}
      webviewPanels={[]}
      extPanelHandle={null}
      onSelectPanel={() => {}}
      tokens={chromeTokens()}
      landscape={landscape}
      sidebarOpen={sidebarOpen}
      activeActivity="explorer"
      workspaceName="ws"
      entries={[]}
      expanded={{}}
      childrenByUri={{}}
      scm={{branch: '', changes: []} as never}
      search={{} as never}
      onOpenHit={noop}
      onOpenFolder={noop}
      onPreviewReplace={noop}
      onShowText={noop}
      debugStopped={undefined}
      breakLines={[]}
      onNew={noop}
      onRefresh={noop}
      onCollapse={noop}
      onClose={onClose}
      onOpenFile={noop}
      onOpenDir={noop}
      onOpenDiff={noop}
      onOpenView={noop}
      openViews={[]}
      activeViewId={null}
      onSelectView={noop}
      onShowExtensions={noop}
      revealUri={null}
      currentUri={null}
      onRevealed={noop}
      onStatus={noop}
    />
  );
}

const wrapStyle = (tree: ReactTestRenderer.ReactTestRenderer) =>
  StyleSheet.flatten(
    tree.root.findAll(n => typeof n.type === 'string' && StyleSheet.flatten(n.props.style)?.zIndex === 1)[0].props.style,
  );

const paneWidth = (tree: ReactTestRenderer.ReactTestRenderer) =>
  StyleSheet.flatten(tree.root.findByProps({testID: 'part-sidebar'}).props.style).width;

const wrapWidth = (tree: ReactTestRenderer.ReactTestRenderer) => wrapStyle(tree).width - SASH_GUTTER;

const handleOf = (tree: ReactTestRenderer.ReactTestRenderer) => tree.root.findByProps({accessibilityLabel: 'Resize sidebar'});

const act = (handle: ReactTestRenderer.ReactTestInstance, actionName: string) =>
  ReactTestRenderer.act(() => handle.props.onAccessibilityAction({nativeEvent: {actionName}}));

afterEach(() => rememberSidebarWidth(DEFAULT_WIDTH, WINDOW_WIDTH));

describe('sidebar width helpers', () => {
  test('clampSidebarWidth keeps 200 dp .. 60% of the window', () => {
    expect(clampSidebarWidth(50, 750)).toBe(200);
    expect(clampSidebarWidth(300, 750)).toBe(300);
    expect(clampSidebarWidth(900, 750)).toBe(450);
    expect(clampSidebarWidth(NaN, 750)).toBe(270);
  });

  test('stepWidth moves 5% of the window and stays clamped', () => {
    expect(stepWidth(300, 800, 1, clampSidebarWidth)).toBe(340);
    expect(stepWidth(300, 800, -1, clampSidebarWidth)).toBe(260);
    expect(stepWidth(210, 800, -1, clampSidebarWidth)).toBe(200);
    expect(stepWidth(470, 800, 1, clampSidebarWidth)).toBe(480);
  });

  test('the remembered width is a share of the window and defaults to 36%', () => {
    expect(sessionSidebarWidth(1000)).toBe(360);
    rememberSidebarWidth(500, 1000);
    expect(sessionSidebarWidth(1000)).toBe(500);
    expect(sessionSidebarWidth(2000)).toBe(1000);
  });
});

describe('landscape sidebar', () => {
  test('Collapse sidebar calls onClose; portrait keeps Close sidebar', () => {
    const onClose = jest.fn();
    const code = render(sidebar(true, true, onClose));
    ReactTestRenderer.act(() => code.root.findByProps({accessibilityLabel: 'Collapse sidebar'}).props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);
    const portrait = render(sidebar(false, true));
    expect(portrait.root.findAllByProps({accessibilityLabel: 'Collapse sidebar'})).toHaveLength(0);
    expect(portrait.root.findAllByProps({accessibilityLabel: 'Close sidebar'}).length).toBeGreaterThan(0);
    expect(portrait.root.findAllByProps({accessibilityLabel: 'Resize sidebar'})).toHaveLength(0);
  });

  test('collapsed width is 0 with no handle; reopening restores the width', () => {
    const tree = render(sidebar(true, true));
    expect(wrapWidth(tree)).toBe(DEFAULT_WIDTH);
    ReactTestRenderer.act(() => tree.update(sidebar(true, false)));
    expect(wrapStyle(tree).width).toBe(0);
    expect(tree.root.findAllByProps({accessibilityLabel: 'Resize sidebar'})).toHaveLength(0);
    ReactTestRenderer.act(() => tree.update(sidebar(true, true)));
    expect(wrapWidth(tree)).toBe(DEFAULT_WIDTH);
  });

  test('any activity icon reopens a collapsed sidebar', () => {
    const press = jest.fn(() => ({onPress: jest.fn()}));
    const bar = render(
      <ActivityBar landscape active="explorer" sidebarOpen={false} panelOpen={false} scmCount={0} press={press} />,
    );
    ReactTestRenderer.act(() => bar.root.findByProps({accessibilityLabel: 'Explorer'}).props.onPress());
    expect(press).toHaveBeenCalledWith('explorer');
  });

  test('the handle is adjustable; increment and decrement step 5% and clamp at 200 dp', () => {
    const tree = render(sidebar(true, true));
    const handle = handleOf(tree);
    expect(handle.props.accessibilityRole).toBe('adjustable');
    expect(handle.props.accessibilityActions).toEqual([{name: 'increment'}, {name: 'decrement'}]);
    act(handle, 'increment');
    expect(wrapWidth(tree)).toBe(DEFAULT_WIDTH + STEP);
    for (let i = 0; i < 10; i++) {
      act(handleOf(tree), 'decrement');
    }
    expect(wrapWidth(tree)).toBe(200);
    for (let i = 0; i < 20; i++) {
      act(handleOf(tree), 'increment');
    }
    expect(wrapWidth(tree)).toBe(Math.floor(WINDOW_WIDTH * 0.6));
  });

  test('the handle sits in a reserved gutter beside the pane, below the header, and reaches only into the sidebar', () => {
    const tree = render(sidebar(true, true));
    expect(wrapStyle(tree).width).toBe(DEFAULT_WIDTH + SASH_GUTTER);
    expect(paneWidth(tree)).toBe(DEFAULT_WIDTH);
    const handle = handleOf(tree);
    expect(StyleSheet.flatten(handle.props.style)).toMatchObject({
      position: 'absolute',
      top: 48,
      bottom: 0,
      right: 0,
      width: SASH_GUTTER,
    });
    expect(handle.props.hitSlop).toEqual({left: 16});
  });

  test('the handle reports min, max and current width, and ignores unknown actions', () => {
    const tree = render(sidebar(true, true));
    expect(handleOf(tree).props.accessibilityValue).toEqual({
      min: 200,
      max: Math.floor(WINDOW_WIDTH * 0.6),
      now: DEFAULT_WIDTH,
    });
    act(handleOf(tree), 'activate');
    expect(wrapWidth(tree)).toBe(DEFAULT_WIDTH);
    act(handleOf(tree), 'increment');
    expect(handleOf(tree).props.accessibilityValue.now).toBe(DEFAULT_WIDTH + STEP);
  });

  test('a resized width is remembered when the pane remounts', () => {
    const first = render(sidebar(true, true));
    act(handleOf(first), 'increment');
    const second = render(sidebar(true, true));
    expect(wrapWidth(second)).toBe(DEFAULT_WIDTH + STEP);
  });
});

describe('bottom panel', () => {
  const host = {activeTab: 'terminal', onSelectTab: noop, onClose: noop} as unknown as HostProps;

  test('a preview of the closed panel lies over the editor and adds no height; the host stays shut (press US2-AC1, FR-5)', () => {
    const tree = render(
      <>
        <PanelHandle over panHandlers={{} as PanHandlers} onStep={noop} height={200} usableHeight={800} />
        <PanelArea {...host} tokens={chromeTokens()} panelOpen={false} shownOpen panelHeight={200} hostOpen={false} />
      </>,
    );
    const flat = (id: string) => StyleSheet.flatten(tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === id)[0].props.style);
    const handle = flat('panel-resize');
    expect((handle.marginTop as number) + (handle.height as number) + (flat('part-panel').height as number)).toBe(0);
  });

  test('the resize handle takes the accent colour from finger down until the touch ends (press US3-AC1, AC4)', () => {
    const tree = render(<PanelHandle panHandlers={{} as PanHandlers} onStep={noop} height={200} usableHeight={800} />);
    const node = (id: string) => tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === id)[0];
    const colour = () => StyleSheet.flatten(node('panel-grip').props.style).backgroundColor;
    for (const end of ['onTouchEnd', 'onTouchCancel']) {
      ReactTestRenderer.act(() => node('panel-resize').props.onTouchStart());
      expect(colour()).toBe(chromeTokens().accent);
      ReactTestRenderer.act(() => node('panel-resize').props[end]());
      expect(colour()).toBe(chromeTokens().grip);
    }
  });

  test('closing the panel keeps the hosted terminal mounted, so its session lives', () => {
    mockHostMounts = 0;
    mockHostUnmounts = 0;
    const el = (open: boolean) => (
      <PanelArea {...host} tokens={chromeTokens()} panelOpen={open} shownOpen={open} panelHeight={200} hostOpen={open} />
    );
    const tree = render(el(true));
    ReactTestRenderer.act(() => tree.update(el(false)));
    const part = tree.root.findByProps({testID: 'part-panel'});
    expect(StyleSheet.flatten(part.props.style).height).toBe(0);
    expect(part.props.pointerEvents).toBe('none');
    ReactTestRenderer.act(() => tree.update(el(true)));
    expect(StyleSheet.flatten(tree.root.findByProps({testID: 'part-panel'}).props.style).height).toBe(200);
    expect(mockHostMounts).toBe(1);
    expect(mockHostUnmounts).toBe(0);
  });

  test('the panel handle is adjustable and reports one step per action', () => {
    const onStep = jest.fn();
    const handle = render(
      <PanelHandle panHandlers={{} as PanHandlers} onStep={onStep} height={200} usableHeight={800} />,
    ).root.findByProps({accessibilityLabel: 'Resize panel'});
    expect(handle.props.accessibilityRole).toBe('adjustable');
    expect(handle.props.hitSlop).toEqual({top: 12});
    expect(handle.props.accessibilityValue).toEqual({min: PANEL_MIN_HEIGHT, max: 600, now: 200});
    act(handle, 'increment');
    act(handle, 'decrement');
    act(handle, 'activate');
    expect(onStep.mock.calls).toEqual([[1], [-1]]);
  });

  test('panel height clamps to 80 dp .. 75% of the window and steps 5%', () => {
    expect(clampPanelHeight(10, 800)).toBe(PANEL_MIN_HEIGHT);
    expect(clampPanelHeight(900, 800)).toBe(600);
    expect(stepPanelHeight(200, 800, 1)).toBe(240);
    expect(stepPanelHeight(200, 800, -1)).toBe(160);
    expect(stepPanelHeight(90, 800, -1)).toBe(PANEL_MIN_HEIGHT);
    expect(stepPanelHeight(590, 800, 1)).toBe(600);
  });
});
