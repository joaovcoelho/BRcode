/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {GestureResponderEvent, HostInstance} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {FileEntryDTO} from '../../host/files';
import {DRAG_SLOP, useTreeDrag} from '../shell/treeDrag';

jest.mock('../../host/app', () => ({haptic: jest.fn()}));

const ROOT = 'file:///w';
const entry = (uri: string, type: 'file' | 'directory'): FileEntryDTO =>
  ({uri, name: uri.split('/').pop()!, type}) as FileEntryDTO;

const SRC = entry(`${ROOT}/src`, 'directory');
const SUB = entry(`${ROOT}/src/sub`, 'directory');
const FILE = entry(`${ROOT}/src/a.ts`, 'file');
const LIB = entry(`${ROOT}/lib`, 'directory');

// The list covers y 100-600; each row is 30 high.
const LIST = {x: 0, y: 100, width: 300, height: 500};
const ROWS = [
  {entry: SRC, parentUri: ROOT, y: 100},
  {entry: SUB, parentUri: SRC.uri, y: 130},
  {entry: FILE, parentUri: SRC.uri, y: 160},
  {entry: LIB, parentUri: ROOT, y: 190},
];

const node = (x: number, y: number, width: number, height: number) =>
  ({
    measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(x, y, width, height),
  }) as unknown as HostInstance;

const at = (pageX: number, pageY: number) => ({nativeEvent: {pageX, pageY}}) as GestureResponderEvent;

function mount() {
  const onMove = jest.fn();
  const onMenu = jest.fn();
  let api!: ReturnType<typeof useTreeDrag>;
  function Probe() {
    api = useTreeDrag({rootUri: ROOT, onMove, onMenu});
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  api.container.current = node(LIST.x, LIST.y, LIST.width, LIST.height);
  for (const r of ROWS) {
    api.drag.register(r.entry.uri, node(LIST.x, r.y, LIST.width, 30), r.entry, r.parentUri);
  }
  return {onMove, onMenu, api: () => api};
}

type Harness = ReturnType<typeof mount>;

function hold(h: Harness, dragged: FileEntryDTO) {
  const row = ROWS.find(r => r.entry === dragged)!;
  ReactTestRenderer.act(() => h.api().hold(row.entry, row.parentUri, at(10, row.y + 15)));
}

let last: GestureResponderEvent;

function dragTo(h: Harness, pageX: number, pageY: number) {
  last = at(pageX, pageY);
  ReactTestRenderer.act(() => {
    expect(h.api().responder.onMoveShouldSetResponderCapture!(at(pageX, pageY))).toBe(true);
    h.api().responder.onResponderGrant!(at(pageX, pageY));
  });
  ReactTestRenderer.act(() => h.api().responder.onResponderMove!(at(pageX, pageY)));
}

/** Lifts the finger where the drag last was. */
const release = (h: Harness) => ReactTestRenderer.act(() => h.api().responder.onResponderRelease!(last));

test('release over another folder moves the file there once', () => {
  const h = mount();
  hold(h, FILE);
  dragTo(h, 10, 205);
  expect(h.api().dragging).toBe(FILE);
  release(h);
  expect(h.onMove).toHaveBeenCalledTimes(1);
  expect(h.onMove).toHaveBeenCalledWith(FILE, LIB.uri);
  expect(h.api().dragging).toBeNull();
});

test('release over the folder the file is already in does not move', () => {
  const h = mount();
  hold(h, FILE);
  dragTo(h, 10, 115);
  release(h);
  expect(h.onMove).not.toHaveBeenCalled();
});

test('release outside the tree cancels the drag', () => {
  const h = mount();
  hold(h, FILE);
  dragTo(h, 400, 205);
  release(h);
  expect(h.onMove).not.toHaveBeenCalled();
  expect(h.api().dragging).toBeNull();
});

test('release over a folder inside the dragged folder does not move', () => {
  const h = mount();
  hold(h, SRC);
  dragTo(h, 10, 145);
  release(h);
  expect(h.onMove).not.toHaveBeenCalled();
});

test('a terminated drag clears the state and does not move', () => {
  const h = mount();
  hold(h, FILE);
  dragTo(h, 10, 205);
  expect(h.api().dragging).toBe(FILE);
  ReactTestRenderer.act(() => h.api().responder.onResponderTerminate!(at(10, 205)));
  expect(h.api().dragging).toBeNull();
  expect(h.onMove).not.toHaveBeenCalled();
});

test('a move within the slop stays a press that opens the menu', () => {
  const h = mount();
  hold(h, FILE);
  expect(h.api().responder.onMoveShouldSetResponderCapture!(at(10 + DRAG_SLOP, 175))).toBe(false);
  ReactTestRenderer.act(() => h.api().drag.onPressOut());
  expect(h.onMenu).toHaveBeenCalledTimes(1);
  expect(h.onMenu).toHaveBeenCalledWith(FILE, SRC.uri, expect.anything());
  expect(h.onMove).not.toHaveBeenCalled();
});
