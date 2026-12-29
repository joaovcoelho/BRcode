/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import ReactTestRenderer from 'react-test-renderer';

const mockBound: Record<string, (args: unknown[]) => Promise<unknown>> = {};
jest.mock('../../host/commands', () => ({
  bindCommand: (id: string, fn: (args: unknown[]) => Promise<unknown>) => {
    mockBound[id] = fn;
  },
  executeCommand: async (id: string, args: unknown[] = []) => mockBound[id]?.(args),
}));
jest.mock('../../host/configuration', () => ({
  refuseUserSettings: (uri: string) => {
    if (uri.includes('user-settings')) {
      throw new Error('user settings are not available to extensions');
    }
  },
}));
let mockStatus: (status: {state: string}) => void = () => {};
jest.mock('../../host/extHost', () => ({
  sendEditorEvent: jest.fn(),
  onExtHostStatus: (fn: typeof mockStatus) => {
    mockStatus = fn;
    return () => {};
  },
}));

import {closeDiffRequest, closeExtDiff, diffFailedRequest, resetExtDiffs, showDiffRequest, useExtDiffs} from '../../host/extDiffs';
import {sendEditorEvent} from '../../host/extHost';
import {DIFF_FAILED, useExtensionDiffs} from '../shell/useExtensionDiffs';

const request = (id: string, extra = {}) => ({id, title: `${id} (proposed)`, uri: `agentfs:/w/${id}.js`, originalUri: `file:///w/${id}.js`, original: 'old', modified: 'new', ...extra});
const show = jest.fn();
const leave = jest.fn();
const notice = jest.fn();
const Harness = ({held, onScreen = true}: {held?: string; onScreen?: boolean}) => {
  useExtensionDiffs({held, onScreen, show, leave, notice});
  return null;
};
let root: ReactTestRenderer.ReactTestRenderer;
const render = (el: React.ReactElement) => ReactTestRenderer.act(async () => (root ? root.update(el) : void (root = ReactTestRenderer.create(el))));
const act = (fn: () => unknown) => ReactTestRenderer.act(async () => void (await fn()));
const ids = () => useExtDiffs.getState().diffs.map(d => d.id);

beforeEach(async () => {
  await render(<Harness />);
  await act(resetExtDiffs);
  jest.clearAllMocks();
});

test('US5-AC1: a comparison an extension opens is shown with both texts', async () => {
  await act(() => showDiffRequest(request('a')));
  expect(show).toHaveBeenCalledWith({id: 'a', title: 'a (proposed)', uri: 'agentfs:/w/a.js', original: 'old', modified: 'new'});
  await act(() => showDiffRequest(request('a', {modified: 'newer'})));
  expect(useExtDiffs.getState().diffs).toEqual([expect.objectContaining({id: 'a', modified: 'newer'})]);
});

test('US5-AC4: an answered comparison gives way to the next pending one, then to what it covered', async () => {
  await act(() => showDiffRequest(request('a')));
  await act(() => showDiffRequest(request('b')));
  await render(<Harness held="b" />);
  show.mockClear();
  await act(() => closeDiffRequest({id: 'b'}));
  expect(show).toHaveBeenCalledWith(expect.objectContaining({id: 'a'}));
  expect(leave).not.toHaveBeenCalled();
  await render(<Harness held="a" />);
  await act(() => closeDiffRequest({id: 'a'}));
  expect(leave).toHaveBeenCalledTimes(1);
  expect(sendEditorEvent).not.toHaveBeenCalled();
});

test('US5-AC6: one answered in the chat, behind it, never takes the screen for another', async () => {
  await act(() => showDiffRequest(request('a')));
  await act(() => showDiffRequest(request('b')));
  await render(<Harness held="b" onScreen={false} />);
  show.mockClear();
  await act(() => closeDiffRequest({id: 'b'}));
  expect(show).not.toHaveBeenCalled();
  expect(leave).toHaveBeenCalledTimes(1);
});

test('closing the tab tells the extension', async () => {
  await act(() => showDiffRequest(request('a')));
  await act(() => closeExtDiff('a'));
  expect(ids()).toEqual([]);
  expect(sendEditorEvent).toHaveBeenCalledWith({type: 'diffClosed', id: 'a'});
});

test('US5-AC7: a comparison that cannot be shown says so and opens nothing', async () => {
  await act(diffFailedRequest);
  expect(notice).toHaveBeenCalledWith(DIFF_FAILED);
  expect(DIFF_FAILED).toBe('Could not show this change. Answer it in the chat.');
  await expect(showDiffRequest({id: 'a'})).rejects.toThrow('bad request');
  await expect(showDiffRequest(request('a', {originalUri: 'file:///data/user-settings.json'}))).rejects.toThrow('not available to extensions');
  expect(ids()).toEqual([]);
});

test('a stopped extension host takes its comparisons with it', async () => {
  await act(() => showDiffRequest(request('a')));
  await act(() => mockStatus({state: 'crashed'}));
  expect(ids()).toEqual([]);
});
