/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const listeners: ((s: {state: string}) => void)[] = [];
jest.mock('../../host/extHost', () => ({onExtHostStatus: jest.fn(fn => (listeners.push(fn), () => {}))}));
jest.mock('../../host/extWebviews', () => ({reportPanelStates: jest.fn(), resetExtWebviews: jest.fn()}));

import {reportPanelStates, resetExtWebviews, type ExtWebviewDTO} from '../../host/extWebviews';
import {SESSIONS_CLOSED, useSessionLifecycle} from '../shell/useSessionLifecycle';

const notice = jest.fn();
const P = (handle: string) => ({handle}) as ExtWebviewDTO;
function Probe({panels, shown}: {panels: ExtWebviewDTO[]; shown: string | null}) {
  useSessionLifecycle(panels, shown, 0, notice);
  return null;
}
const status = (state: string) => ReactTestRenderer.act(() => listeners.forEach(fn => fn({state})));

test('US1-AC9: after a crash with sessions open the dead pages go and one message says so', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<Probe panels={[P('a'), P('b')]} shown="a" />);
  });
  status('crashed');
  expect(resetExtWebviews).toHaveBeenCalledTimes(1);
  await ReactTestRenderer.act(() => tree.update(<Probe panels={[]} shown={null} />));
  status('starting');
  expect(notice).not.toHaveBeenCalled();
  status('ready');
  status('ready');
  expect(notice.mock.calls).toEqual([[SESSIONS_CLOSED]]);
  status('stopped');
  status('ready');
  expect(notice).toHaveBeenCalledTimes(1);
});

test('a stop, as on a folder switch, closes the pages of the old host too', async () => {
  (resetExtWebviews as jest.Mock).mockClear();
  notice.mockClear();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<Probe panels={[P('a')]} shown="a" />);
  });
  status('stopped');
  expect(resetExtWebviews).toHaveBeenCalled();
  status('ready');
  expect(notice).toHaveBeenCalledWith(SESSIONS_CLOSED);
});

test('FR-10: extensions hear which panel is on screen on every switch', async () => {
  (reportPanelStates as jest.Mock).mockClear();
  let tree!: ReactTestRenderer.ReactTestRenderer;
  const panels = [P('a'), P('b')];
  await ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<Probe panels={panels} shown="a" />);
  });
  await ReactTestRenderer.act(() => tree.update(<Probe panels={panels} shown="b" />));
  await ReactTestRenderer.act(() => tree.update(<Probe panels={panels} shown={null} />));
  expect((reportPanelStates as jest.Mock).mock.calls.map(c => c[0])).toEqual(['a', 'b', null]);
});
