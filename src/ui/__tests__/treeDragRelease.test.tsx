/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {GestureResponderEvent, HostInstance} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {FileEntryDTO} from '../../host/files';
import {useTreeDrag} from '../shell/treeDrag';

jest.mock('../../host/app', () => ({haptic: jest.fn()}));

const SRC: FileEntryDTO = {uri: 'w/src', name: 'src', type: 'directory'};
const API: FileEntryDTO = {uri: 'w/src/api', name: 'api', type: 'directory'};
const LIB: FileEntryDTO = {uri: 'w/lib', name: 'lib', type: 'directory'};
const FILE: FileEntryDTO = {uri: 'w/src/api/a.ts', name: 'a.ts', type: 'file'};
const box = (y: number, height: number) =>
  ({measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) => done(0, y, 300, height)}) as unknown as HostInstance;
const at = (pageY: number, pageX = 10) => ({nativeEvent: {pageX, pageY}}) as GestureResponderEvent;

/** Drags `a.ts` to `moved`, then lifts the finger at `lifted`. Rows: src 0, api 30, a.ts 60, lib 90. */
function dragAndLift(moved: GestureResponderEvent, lifted: GestureResponderEvent) {
  const onMove = jest.fn();
  let api!: ReturnType<typeof useTreeDrag>;
  function Probe() {
    api = useTreeDrag({rootUri: 'w', onMove, onMenu: jest.fn()});
    return null;
  }
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe />);
  });
  api.container.current = box(0, 500);
  [SRC, API, FILE, LIB].forEach((entry, i) => api.drag.register(entry.uri, box(i * 30, 30), entry, entry === FILE ? API.uri : 'w'));
  ReactTestRenderer.act(() => api.hold(FILE, API.uri, at(75)));
  ReactTestRenderer.act(() => {
    api.responder.onMoveShouldSetResponderCapture!(moved);
    api.responder.onResponderGrant!(moved);
    api.responder.onResponderMove!(moved);
  });
  ReactTestRenderer.act(() => api.responder.onResponderRelease!(lifted));
  return onMove.mock.calls;
}

test('a drop lands where the finger lifts, not at the last move', () => {
  expect(dragAndLift(at(15), at(45))).toEqual([]);
  expect(dragAndLift(at(15), at(105))).toEqual([[FILE, LIB.uri]]);
});

test('lifting outside the list cancels, also when the last move was over a folder', () => {
  expect(dragAndLift(at(105), at(105, 400))).toEqual([]);
});
