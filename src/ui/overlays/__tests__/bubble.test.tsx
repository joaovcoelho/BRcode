/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {AccessibilityInfo, Animated, AppState, FlatList, StyleSheet, Text} from 'react-native';
import {dismissBubble, getBubble, hoverPath, moveBubbleField, place, setBubbleObstacle, showBubble, useBubbleRoom, type BubbleSide, type BubbleSpec, type Rect, tailDrops} from '../bubble';
import {BubbleLayer} from '../BubbleLayer';

const PILL = {width: 60, height: 36};
const PHONE = {width: 411, height: 560};
const panels: {[side in BubbleSide]: Rect} = {
  left: {x: 0, y: 40, width: 320, height: 470},
  right: {x: 91, y: 40, width: 320, height: 470},
  bottom: {x: 0, y: 300, width: 411, height: 260},
  none: {x: 0, y: 40, width: 411, height: 520},
};
const field = (side: BubbleSide): Rect => ({x: panels[side].x + 40, y: panels[side].y + 100, width: 120, height: 32});
const spec = (side: BubbleSide, more: Partial<BubbleSpec> = {}): BubbleSpec => ({
  side, panel: panels[side], label: 'Words', spoken: 'Say words', onPress: jest.fn(), ...more,
});

let appState: (state: string) => void;
let reduced = false;
const trees: ReactTestRenderer.ReactTestRenderer[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  reduced = false;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduced);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => ((appState = listener as never), {remove: () => {}}) as never);
});
afterEach(() => {
  ReactTestRenderer.act(() => {
    dismissBubble();
    jest.runOnlyPendingTimers();
  });
  ReactTestRenderer.act(() => trees.splice(0).forEach(tree => tree.unmount()));
  jest.restoreAllMocks();
  jest.useRealTimers();
});

async function layer(extra?: React.ReactNode) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<>{extra}<BubbleLayer /></>);
  });
  trees.push(tree);
  const one = (testID: string) => tree.root.findAll(n => n.props?.testID === testID && typeof n.type === 'string')[0];
  return {
    tree,
    one,
    style: (testID: string) => StyleSheet.flatten(one(testID).props.style) as any,
    show(next: BubbleSpec) {
      let id = 0;
      ReactTestRenderer.act(() => void (id = showBubble(next)));
      ReactTestRenderer.act(() => one('bubble-pill').props.onLayout({nativeEvent: {layout: PILL}}));
      return id;
    },
    button: (spoken: string) => tree.root.findAll(n => n.props.accessibilityLabel === spoken && n.props.onPress)[0],
  };
}
const wait = (ms: number) => ReactTestRenderer.act(() => void jest.advanceTimersByTime(ms));
const put = (s: BubbleSpec, window = PHONE) => place(s, PILL, window, window.height);

/** Where the pill is drawn: its layer is larger, with room for the tail and the shadow. */
const pillAt = (page: {style: (id: string) => {left: number; top: number; padding: number}}) => {
  const {left, top, padding} = page.style('bubble');
  return {left: left + padding, top: top + padding};
};

test('US1-AC1: the pill rests 6 dp beside the panel and 8 dp above its bottom, growing from the tail tip', () => {
  const at = put(spec('left'));
  expect(at).toMatchObject({x: 326, y: 466, tail: 'left', inside: false});
  expect(at.origin[0]).toBeCloseTo(-9.6);
  expect(at.origin[1]).toBe(18);
});

test('US1-AC5: on a narrow phone "Hide" rests at least 8 dp before the edge, only the tail over the page', () => {
  const at = put(spec('left', {panel: {x: 0, y: 40, width: 280, height: 500}}), {width: 360, height: 560});
  expect(at.x).toBeGreaterThanOrEqual(280);
  expect(at.x + PILL.width).toBeLessThanOrEqual(360 - 8);
});

test('US1-AC11: on a tablet it comes out of the right edge of the Search page, the same size', () => {
  const at = put(spec('left', {panel: {x: 48, y: 40, width: 300, height: 500}}), {width: 1280, height: 560});
  expect(at).toMatchObject({x: 354, y: 496, inside: false});
});

test('US1-AC7: a full page with no room keeps it inside at the bottom right, and the list gets room to scroll', async () => {
  function Page() {
    const room = useBubbleRoom();
    return <FlatList data={['a']} renderItem={() => <Text>a</Text>} contentContainerStyle={{paddingBottom: room}} />;
  }
  const page = await layer(<Page />);
  const window = {x: 0, y: 0, width: 411, height: 560};
  ReactTestRenderer.act(() => page.one('bubble-layer').props.onLayout({nativeEvent: {layout: window}}));
  const full = {x: 0, y: 0, width: 411, height: 560};
  page.show(spec('none', {panel: full}));
  expect(pillAt(page)).toMatchObject({left: 411 - 8 - 60, top: 560 - 8 - 36});
  expect(page.one('bubble-tail')).toBeUndefined();
  expect(page.tree.root.findByType(FlatList).props.contentContainerStyle).toEqual({paddingBottom: 44});
  ReactTestRenderer.act(() => dismissBubble());
  expect(page.tree.root.findByType(FlatList).props.contentContainerStyle).toEqual({paddingBottom: 0});
});

test('US1-AC8: the oval follows the drawn size: 10% wide and 7.5% high of the shorter side, closed', () => {
  for (const [width, height] of [[60, 36], [240, 40]]) {
    const points = hoverPath(width, height);
    expect(points.length).toBeGreaterThanOrEqual(25);
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(height * 0.1);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(height * 0.075);
    expect(points.at(-1)!.x).toBeCloseTo(points[0].x);
    expect(points.at(-1)!.y).toBeCloseTo(points[0].y);
  }
});

test('US1-AC8: one loop of 3 s builds up over 600 ms, and the touch area stays still', async () => {
  const timing = jest.spyOn(Animated, 'timing');
  const loop = jest.spyOn(Animated, 'loop');
  const page = await layer();
  page.show(spec('left'));
  const durations = timing.mock.calls.map(c => c[1].duration);
  expect(durations).toEqual(expect.arrayContaining([300, 600, 3000]));
  expect(timing.mock.calls.every(c => c[1].useNativeDriver)).toBe(true);
  expect(loop).toHaveBeenCalledTimes(1);
  const before = page.style('bubble-touch');
  wait(1000);
  expect(page.style('bubble-touch')).toEqual(before);
  expect(before).toMatchObject({left: 326, width: 60, height: 48});
  expect(before.transform).toBeUndefined();
});

test.each<[BubbleSide, boolean, string | null]>([
  ['left', false, 'left'], ['left', true, 'left'],
  ['right', false, 'right'], ['right', true, 'right'],
  ['bottom', false, 'down'], ['bottom', true, 'down'],
  ['none', false, null], ['none', true, 'down'],
])('US1-AC9: a panel at %s, field %s: side, tail, words, spoken name, one action', async (side, joined, tail) => {
  const next = spec(side, joined ? {field: field(side)} : {});
  const at = put(next);
  expect(at.tail).toBe(tail);
  if (side === 'left') {
    expect(at.x).toBe(326);
  }
  if (side === 'right') {
    expect(at.x).toBe(91 - 6 - 60);
  }
  if (side === 'bottom') {
    expect(at.y).toBe(300 - 6 - 36);
    expect(at.x + (joined ? at.tailAt : 0)).toBe(joined ? 100 : 411 - 8 - 60);
  }
  if (joined && (side === 'left' || side === 'right')) {
    expect(at.y + at.tailAt).toBe(156);
  }
  const page = await layer();
  page.show(next);
  expect(page.tree.root.findAllByType(Text).map(n => n.props.children)).toContain('Words');
  const button = page.button('Say words');
  expect(button.props.accessibilityRole).toBe('button');
  ReactTestRenderer.act(() => button.props.onPress());
  expect(next.onPress).toHaveBeenCalledTimes(1);
  expect(getBubble()).toBeNull();
  expect(page.button('Say words')).toBeUndefined();
});

test('US1-AC10: it follows its field, leaves when the field is out of view and stays away', async () => {
  const page = await layer();
  const id = page.show(spec('left', {field: field('left')}));
  ReactTestRenderer.act(() => moveBubbleField(id, {...field('left'), y: 80}));
  expect(pillAt(page).top).toBe(78);
  ReactTestRenderer.act(() => moveBubbleField(id, {...field('left'), y: 0}));
  expect(getBubble()).toBeNull();
  ReactTestRenderer.act(() => moveBubbleField(id, field('left')));
  expect(getBubble()).toBeNull();
  const again = page.show(spec('left', {field: field('left')}));
  ReactTestRenderer.act(() => moveBubbleField(again, null));
  expect(getBubble()).toBeNull();
});

test('US1-AC4: with reduced motion it appears in place: no growth, movement or hover, and leaves in one step', async () => {
  reduced = true;
  const loop = jest.spyOn(Animated, 'loop');
  const timing = jest.spyOn(Animated, 'timing');
  const page = await layer();
  page.show(spec('left'));
  expect(page.style('bubble').transform).toBeUndefined();
  expect(page.style('bubble').opacity).toBe(1);
  expect(loop).not.toHaveBeenCalled();
  expect(timing).not.toHaveBeenCalled();
  expect(page.button('Say words').props.autoFocus).toBeUndefined();
  ReactTestRenderer.act(() => dismissBubble());
  expect(page.one('bubble')).toBeUndefined();
});

test('US1-AC3: it leaves when the app goes to the background, with no animation or timer left', async () => {
  const page = await layer();
  page.show(spec('left'));
  ReactTestRenderer.act(() => appState('background'));
  expect(getBubble()).toBeNull();
  wait(1000);
  expect(page.one('bubble')).toBeUndefined();
  // A loop still running would ask for another frame here.
  ReactTestRenderer.act(() => jest.runOnlyPendingTimers());
  expect(jest.getTimerCount()).toBe(0);
});

test('the same bubble shown again keeps its id, so the entrance does not replay', () => {
  const id = showBubble(spec('left'));
  expect(showBubble(spec('left'))).toBe(id);
});

test('it goes above a chip or a card that is in its place', async () => {
  const page = await layer();
  ReactTestRenderer.act(() => setBubbleObstacle('chip', {x: 200, y: 460, width: 200, height: 40}));
  page.show(spec('left'));
  expect(pillAt(page).top).toBe(460 - 8 - 36);
  ReactTestRenderer.act(() => setBubbleObstacle('chip', null));
  expect(pillAt(page).top).toBe(466);
});

test.each([[60, 36], [240, 40], [30, 20]])('the tail is one chain from the edge to a %d x %d pill', (width, height) => {
  const at = place({side: 'left', panel: {x: 0, y: 0, width: 100, height: 500}, label: '', spoken: '', onPress: () => {}}, {width, height}, {width: 411, height: 600}, 600);
  const [far, near] = tailDrops(at, {width, height});
  expect(at.x + far.x - far.size / 2).toBeLessThanOrEqual(100);
  expect(far.x + far.size / 2).toBeGreaterThan(near.x - near.size / 2);
  expect(near.x + near.size / 2).toBeGreaterThan(0);
  expect(far.size).toBeLessThan(near.size);
});
