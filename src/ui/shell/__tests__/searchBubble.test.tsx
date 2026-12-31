/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import ReactTestRenderer from 'react-test-renderer';
import {FlatList} from 'react-native';
import {dismissBubble, getBubble} from '../../overlays/bubble';
import {hide} from '../../keyboard/controller';
import {SearchPane} from '../SearchPane';
import type {SearchState} from '../useWorkspaceSearch';

let mockInset = 300;
jest.mock('../../layout', () => ({...jest.requireActual('../../layout'), useKeyboardInset: () => mockInset}));
jest.mock('../../keyboard/controller', () => ({hide: jest.fn()}));
jest.mock('../../../host/search', () => ({startTextSearch: jest.fn()}));
jest.mock('../../../host/replace', () => ({}));
jest.mock('../../../host/scm', () => ({}));
jest.mock('../../../host/app', () => ({haptic: jest.fn()}));
jest.mock('../../useTreeLines', () => ({useTreeLines: () => ({lines: {mode: 'none'}, touch: {}})}));

const file = {path: 'a.txt', matches: [{line: 1, column: 1, endLine: 1, endColumn: 7, before: '', inside: 'needle', after: '', context: 'needle', contextStart: 0, contextEnd: 6}]};
const search = {
  hasFolder: true, query: 'needle', replace: '', include: '', exclude: '', files: [file], folded: new Set(), collapse: 'alwaysExpand', count: 1, countLine: '1 result',
  status: 'done', details: true, showReplace: true, history: {searches: [], replaces: []}, left: [], scroll: {current: 0},
  onQuery: jest.fn(), onInclude: jest.fn(), onExclude: jest.fn(), onReplaceText: jest.fn(),
} as unknown as SearchState;

const DRAG = {nativeEvent: {contentSize: {height: 900}, layoutMeasurement: {height: 400}}};

function render(props: {visible?: boolean} = {}) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  const page = (visible: boolean) => (
    <SearchPane search={search} visible={visible} onOpen={() => {}} onOpenFolder={() => {}} onPreview={() => {}} onShowText={() => {}} />
  );
  ReactTestRenderer.act(() => {
    // The page's place on the screen: the drawer, under the title bar.
    tree = ReactTestRenderer.create(page(props.visible ?? true));
  });
  const pane = tree.root.findAll(n => n.props.testID === 'activity-search' && n.instance)[0];
  pane.instance.measureInWindow = (done: (...box: number[]) => void) => done(0, 40, 320, 470);
  const list = () => tree.root.findByType(FlatList).props;
  return {
    tree,
    drag: (event = DRAG) => ReactTestRenderer.act(() => list().onScrollBeginDrag(event)),
    field: (testID: string) => tree.root.findAll(n => n.props.testID === testID && n.props.onChangeText).at(-1)!.props,
    rerender: (visible = true) => ReactTestRenderer.act(() => tree.update(page(visible))),
    list,
  };
}

beforeEach(() => {
  mockInset = 300;
  dismissBubble();
});

test('US1-AC1: the first drag asks for "Hide" out of the left panel; a programmed scroll does not', () => {
  const page = render();
  ReactTestRenderer.act(() => page.list().onScroll({nativeEvent: {contentOffset: {y: 90}}}));
  expect(getBubble()).toBeNull();
  page.drag();
  expect(getBubble()).toMatchObject({side: 'left', panel: {x: 0, y: 40, width: 320, height: 470}, label: 'Hide', spoken: 'Hide keyboard'});
  const {id} = getBubble()!;
  page.drag();
  expect(getBubble()!.id).toBe(id);
});

test('US1-AC2: its tap closes the keyboard and changes nothing else', () => {
  const page = render();
  page.drag();
  getBubble()!.onPress();
  expect(hide).toHaveBeenCalledTimes(1);
  expect(search.onQuery).not.toHaveBeenCalled();
});

test('US1-AC3: typing, a field focus or tap, the keyboard, the drawer and the page each remove it, and the next drag brings it back', () => {
  const page = render();
  const touch = (event: () => void) => () => ReactTestRenderer.act(event);
  const events: Array<() => void> = [
    touch(() => page.field('search-query').onChangeText('n')),
    touch(() => page.field('search-include').onChangeText('n')),
    touch(() => page.field('search-query').onFocus({})),
    touch(() => page.field('search-replace').onPressIn({})),
    () => {
      mockInset = 0;
      page.rerender();
      mockInset = 300;
      page.rerender();
    },
    () => {
      page.rerender(false);
      page.rerender(true);
    },
  ];
  for (const event of events) {
    page.drag();
    expect(getBubble()).not.toBeNull();
    event();
    expect(getBubble()).toBeNull();
  }
  expect(search.onQuery).toHaveBeenCalledWith('n');
  page.drag();
  ReactTestRenderer.act(() => page.tree.unmount());
  expect(getBubble()).toBeNull();
});

test('US1-AC6: nothing to scroll, a closed keyboard and the thin bar give no bubble', () => {
  const page = render();
  page.drag({nativeEvent: {contentSize: {height: 200}, layoutMeasurement: {height: 400}}});
  expect(getBubble()).toBeNull();
  for (const inset of [0, 48]) {
    mockInset = inset;
    page.rerender();
    page.drag();
    expect(getBubble()).toBeNull();
  }
});
