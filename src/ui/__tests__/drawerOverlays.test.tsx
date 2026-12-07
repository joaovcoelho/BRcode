/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Dimensions, StyleSheet, Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {Drawer} from '../overlays/Drawer';
import {EDGE_SWIPE_TOP, EdgeSwipe} from '../overlays/EdgeSwipe';
import {
  DRAWER_MAX_FRACTION,
  DRAWER_MIN_FRACTION,
  EDGE_STRIP_WIDTH,
  HANDLE_INSIDE,
  HANDLE_TOUCH_WIDTH,
  rememberDrawerWidth,
  stepDrawerWidth,
} from '../overlays/drawerGestures';

const WINDOW = Dimensions.get('window').width;

function mount(el: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(el);
  });
  return tree;
}

afterEach(() => rememberDrawerWidth(WINDOW * 0.78, WINDOW));

describe('EdgeSwipe geometry', () => {
  const strip = () => {
    const tree = mount(<EdgeSwipe enabled panelExtent={0} onOpen={jest.fn()} />);
    return StyleSheet.flatten(tree.root.findByProps({testID: 'edge-swipe'}).props.style);
  };

  test('starts below the 48 dp title bar and the 40 dp tab strip', () => {
    expect(EDGE_SWIPE_TOP).toBe(48 + 40);
    expect(strip().top).toBeGreaterThanOrEqual(EDGE_SWIPE_TOP);
  });

  test('hugs the left edge and is narrower than the 32 dp system gesture exclusion', () => {
    expect(strip()).toMatchObject({left: 0, width: EDGE_STRIP_WIDTH});
    expect(EDGE_STRIP_WIDTH).toBeLessThanOrEqual(32);
  });

  test('renders nothing while disabled', () => {
    const tree = mount(<EdgeSwipe enabled={false} panelExtent={0} onOpen={jest.fn()} />);
    expect(tree.toJSON()).toBeNull();
  });
});

describe('Drawer resize handle', () => {
  const drawer = (onClose = jest.fn()) =>
    mount(
      <Drawer open onClose={onClose}>
        <Text>body</Text>
      </Drawer>,
    );
  const handle = (tree: ReactTestRenderer.ReactTestRenderer) =>
    tree.root.find(n => typeof n.type === 'string' && n.props.accessibilityLabel === 'Resize sidebar');
  const panelWidth = (tree: ReactTestRenderer.ReactTestRenderer) =>
    tree.root.find(n => typeof n.type === 'string' && StyleSheet.flatten(n.props.style)?.zIndex === 1);

  test('no ancestor of the handle owns the swipe-to-close responder', () => {
    const tree = drawer();
    for (let node = handle(tree).parent; node; node = node.parent) {
      if (node.props.accessibilityLabel !== 'Resize sidebar') {
        expect(node.props.onMoveShouldSetResponder).toBeUndefined();
      }
    }
    expect(handle(tree).props.onMoveShouldSetResponder).toBeDefined();
  });

  test('the close responder still wraps the panel and the scrim', () => {
    const tree = drawer();
    const dismiss = tree.root.find(n => typeof n.type === 'string' && n.props.accessibilityLabel === 'Dismiss sidebar');
    let owner = dismiss.parent;
    while (owner && !owner.props.onMoveShouldSetResponder) {
      owner = owner.parent;
    }
    expect(owner).toBeTruthy();
    expect(owner!.findAll(n => n.props.children === 'body')).not.toHaveLength(0);
  });

  test('the hit area is 44 dp wide around a thin line', () => {
    const tree = drawer();
    expect(HANDLE_TOUCH_WIDTH).toBe(44);
    expect(StyleSheet.flatten(handle(tree).props.style).width).toBe(44);
    const line = handle(tree).findAll(n => typeof n.type === 'string' && StyleSheet.flatten(n.props.style)?.width === 2);
    expect(line.length).toBeGreaterThan(0);
  });

  test('the hit area starts at the panel edge and never covers panel content', () => {
    const tree = drawer();
    expect(HANDLE_INSIDE).toBe(0);
    const panel = StyleSheet.flatten(panelWidth(tree).props.style).width;
    expect(StyleSheet.flatten(handle(tree).props.style).left).toBe(panel);
  });

  test('increment and decrement actions resize and clamp to 60-92%', () => {
    const tree = drawer();
    const act = (actionName: string) =>
      ReactTestRenderer.act(() => handle(tree).props.onAccessibilityAction({nativeEvent: {actionName}}));
    expect(handle(tree).props.accessibilityActions).toEqual([{name: 'increment'}, {name: 'decrement'}]);
    expect(handle(tree).props.accessibilityRole).toBe('adjustable');
    const before = StyleSheet.flatten(panelWidth(tree).props.style).width;
    act('increment');
    expect(StyleSheet.flatten(panelWidth(tree).props.style).width).toBeGreaterThan(before);
    for (let i = 0; i < 20; i++) {
      act('increment');
    }
    expect(StyleSheet.flatten(panelWidth(tree).props.style).width).toBe(Math.floor(WINDOW * DRAWER_MAX_FRACTION));
    for (let i = 0; i < 20; i++) {
      act('decrement');
    }
    expect(StyleSheet.flatten(panelWidth(tree).props.style).width).toBe(Math.floor(WINDOW * DRAWER_MIN_FRACTION));
  });

  test('a resize action never closes the drawer', () => {
    const onClose = jest.fn();
    const tree = drawer(onClose);
    ReactTestRenderer.act(() => handle(tree).props.onAccessibilityAction({nativeEvent: {actionName: 'decrement'}}));
    expect(onClose).not.toHaveBeenCalled();
  });

  test('stepDrawerWidth moves by 5% of the window and clamps', () => {
    expect(stepDrawerWidth(300, 1, 400)).toBe(320);
    expect(stepDrawerWidth(300, -1, 400)).toBe(280);
    expect(stepDrawerWidth(368, 1, 400)).toBe(368);
    expect(stepDrawerWidth(240, -1, 400)).toBe(240);
  });
});
