/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {openPageInBrowser} from '../pageBrowser';

const mockInvoke = jest.fn(async (_name: string, _args: unknown) => 'http://127.0.0.1:5/s/report.html');
jest.mock('../extHost', () => ({invokeMainThread: (name: string, args: unknown) => mockInvoke(name, args)}));
const mockOpen = jest.fn(async (_url: string, _inApp?: boolean) => {});
jest.mock('../app', () => ({openExternal: (url: string, inApp?: boolean) => mockOpen(url, inApp)}));
let mockState = 'off';
let mockChanged!: () => void;
jest.mock('../pageScripts', () => ({
  pageScripts: () => mockState,
  onPageScripts: (fn: () => void) => {
    mockChanged = fn;
  },
}));

const PAGE = {root: 'file:///data/my%20ws', project: 'ws', file: 'report.html'};

beforeEach(() => jest.clearAllMocks());

test('a page without its yes is served with scripts off', async () => {
  mockState = 'off';
  await openPageInBrowser(PAGE, 'unsaved');
  expect(mockInvoke).toHaveBeenCalledWith('openPage', {root: '/data/my ws', file: 'report.html', scripts: false, html: 'unsaved'});
  expect(mockOpen).toHaveBeenCalledWith('http://127.0.0.1:5/s/report.html', false);
});

test('US3-AC14: a revoked page is no longer served', async () => {
  mockState = 'allowed';
  await openPageInBrowser(PAGE);
  expect(mockInvoke).toHaveBeenLastCalledWith('openPage', expect.objectContaining({scripts: true}));
  mockChanged();
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  mockState = 'off';
  mockChanged();
  mockChanged();
  expect(mockInvoke.mock.calls.slice(1)).toEqual([['closePage', {root: '/data/my ws', file: 'report.html'}]]);
});

test('US2-AC10: a phone without a browser says so', async () => {
  mockOpen.mockRejectedValueOnce(new Error('ActivityNotFound'));
  await expect(openPageInBrowser(PAGE)).rejects.toThrow('No app can open this page.');
});
