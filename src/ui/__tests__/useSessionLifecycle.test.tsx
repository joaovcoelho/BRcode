/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const mockListeners: ((s: {state: string}) => void)[] = [];
const mockSent = jest.fn(async (..._args: unknown[]) => {});
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: {registerWebview: jest.fn(), unregisterWebview: jest.fn()}}));
jest.mock('../../host/extHost', () => ({
  onExtHostStatus: jest.fn(fn => (mockListeners.push(fn), () => {})),
  invokeMainThread: (...args: unknown[]) => mockSent(...args),
}));

import {handleWebviewEvent, listWebviewPanels, resetExtWebviews, subscribeExtWebviews} from '../../host/extWebviews';
import {SESSIONS_CLOSED, useSessionLifecycle} from '../shell/useSessionLifecycle';

const notice = jest.fn();
let views: string[] = [];
const closeView = jest.fn((id: string) => {
  views = views.filter(v => v !== id);
});
/** The rows the Sessions list has, from the real panel store and the open agent views. */
const rows = () => [...listWebviewPanels().map(p => p.handle), ...views];

function Probe({shown}: {shown: string | null}) {
  const [, bump] = React.useState(0);
  React.useEffect(() => subscribeExtWebviews(() => bump(n => n + 1)), []);
  useSessionLifecycle(listWebviewPanels(), shown, views, closeView, notice);
  return null;
}
const act = (fn: () => void) => ReactTestRenderer.act(async () => fn());
const status = (state: string) => act(() => mockListeners.forEach(fn => fn({state})));
const openPanel = (handle: string) => handleWebviewEvent({type: 'webviewPanelCreate', handle, viewType: 'x', title: handle, extensionId: 'pub.ai', options: {}});

let tree: ReactTestRenderer.ReactTestRenderer;
beforeEach(async () => {
  jest.clearAllMocks();
  mockListeners.length = 0;
  resetExtWebviews();
  ['a', 'b'].forEach(openPanel);
  views = ['chat.view'];
  await act(() => {
    tree = ReactTestRenderer.create(<Probe shown="a" />);
  });
});
afterEach(() => act(() => tree.unmount()));

test.each(['crashed', 'stopped'])('US1-AC9: when the extension process has %s no dead row stays, and one message says so', async state => {
  expect(rows()).toEqual(['a', 'b', 'chat.view']);
  await status(state);
  expect(rows()).toEqual([]);
  await status('starting');
  expect(notice).not.toHaveBeenCalled();
  await status('ready');
  await status('ready');
  expect(notice.mock.calls).toEqual([[SESSIONS_CLOSED]]);
  await status('stopped');
  await status('ready');
  expect(notice).toHaveBeenCalledTimes(1);
});

test('FR-10: extensions hear which panel is on screen on every switch', async () => {
  await act(() => tree.update(<Probe shown="b" />));
  await act(() => tree.update(<Probe shown={null} />));
  const active = mockSent.mock.calls.map(([, args]) => Object.entries((args as {states?: Record<string, {active: boolean}>}).states ?? {}).find(([, s]) => s.active)?.[0]);
  expect(active).toEqual(['a', 'b', undefined]);
});
