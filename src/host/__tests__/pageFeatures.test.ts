/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockInvoke = jest.fn();
jest.mock('../extHost', () => ({invokeMainThread: (...args: unknown[]) => mockInvoke(...args)}));
jest.mock('../workspace', () => ({toFileUri: (uri: string) => uri.replace('brcode-saf:/', 'file:///')}));

import {getProviders, onProvidersChanged, requestFeature, setProviders} from '../languageFeatures';

beforeEach(() => mockInvoke.mockReset());

test('a page feature request reaches the sidecar with the mirror uri and answers its result', async () => {
  mockInvoke.mockResolvedValue([{text: 'x'}]);
  const args = {handle: 3, uri: 'brcode-saf:/w/a.ts', line: 1, column: 2, text: 'abc', versionId: 4};
  await expect(requestFeature('provideDocumentFormattingEdits', args)).resolves.toEqual([{text: 'x'}]);
  expect(mockInvoke).toHaveBeenCalledWith('provideDocumentFormattingEdits', {...args, uri: 'file:///w/a.ts'});
});

test('a failing or empty sidecar answer is null', async () => {
  mockInvoke.mockRejectedValueOnce(new Error('closed'));
  await expect(requestFeature('provideSignatureHelp', {handle: 1})).resolves.toBeNull();
  mockInvoke.mockResolvedValueOnce(undefined);
  await expect(requestFeature('provideRenameEdits', {handle: 1})).resolves.toBeNull();
});

test('listeners hear every provider list until they unsubscribe', () => {
  const listener = jest.fn();
  const off = onProvidersChanged(listener);
  const items = [{handle: 1, kind: 'rename' as const, languages: ['*']}];
  setProviders(items);
  expect(listener).toHaveBeenCalledWith(items);
  expect(getProviders()).toBe(items);
  off();
  setProviders([]);
  expect(listener).toHaveBeenCalledTimes(1);
});
