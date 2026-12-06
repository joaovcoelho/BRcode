/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockRequestFeature = jest.fn(async (..._args: unknown[]) => null);
jest.mock('../../host/languageFeatures', () => ({requestFeature: (...args: unknown[]) => mockRequestFeature(...args)}));

import {finishCodeActions, presentCodeActions} from '../codeActions';

const plain = {title: 'Plain', handle: 1, cacheId: 7, index: 0};
const second = {title: 'Second', handle: 1, cacheId: 7, index: 1};
const preferred = {title: 'Best', isPreferred: true, handle: 2, cacheId: 4, index: 0};

beforeEach(() => mockRequestFeature.mockClear());

test('actions are shown preferred first', () => {
  const show = jest.fn();
  presentCodeActions([plain, second, preferred], show, jest.fn());
  expect(show).toHaveBeenCalledWith([preferred, plain, second]);
});

test('no actions shows the status message and no list', () => {
  const show = jest.fn();
  const status = jest.fn();
  presentCodeActions([], show, status);
  expect(status).toHaveBeenCalledWith('No code actions available');
  expect(show).not.toHaveBeenCalled();
});

test('a pick applies the action, then releases each distinct list once', async () => {
  await finishCodeActions([plain, second, preferred], second, 'content://a.ts');
  expect(mockRequestFeature.mock.calls).toEqual([
    ['applyCodeAction', {handle: 1, cacheId: 7, index: 1, uri: 'content://a.ts'}],
    ['releaseCodeActions', {handle: 1, cacheId: 7, uri: 'content://a.ts'}],
    ['releaseCodeActions', {handle: 2, cacheId: 4, uri: 'content://a.ts'}],
  ]);
});

test('a cancel only releases', async () => {
  await finishCodeActions([plain, second], undefined, 'content://a.ts');
  expect(mockRequestFeature.mock.calls).toEqual([['releaseCodeActions', {handle: 1, cacheId: 7, uri: 'content://a.ts'}]]);
});
