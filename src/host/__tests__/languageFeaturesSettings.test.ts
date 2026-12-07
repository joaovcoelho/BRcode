/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../extHost', () => ({invokeMainThread: jest.fn(async () => null)}));
jest.mock('../workspace', () => ({toFileUri: (uri: string) => uri}));

import {bootServices, disposeServices} from '../../core';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {invokeMainThread} from '../extHost';
import {completeItems, definitionAt, hoverAt, requestFeature} from '../languageFeatures';

const invoke = invokeMainThread as jest.Mock;
const SETTINGS = 'file:///data/user/user-settings.json';
const TEXT = '{"key":"secret"}';

beforeEach(() => {
  jest.clearAllMocks();
  bootServices();
  registerConfiguration({fs: memoryFs(), userDataPath: '/data/user', posixRoot: ''});
});

afterEach(() => disposeServices());

describe('the user settings file never reaches the extension host through a language feature', () => {
  const position = (uri: string) => ({line: 1, column: 1, uri, text: TEXT, versionId: 1});

  test('every entry point answers empty without a request', async () => {
    const forms = [SETTINGS, 'file:///data//user/./user-settings.json', 'FILE:///data/user/user-settings.json'];
    for (const uri of forms) {
      await expect(requestFeature('provideRenameEdits' as never, {handle: 1, uri, text: TEXT})).resolves.toBeNull();
      await expect(completeItems(position(uri))).resolves.toEqual([]);
      await expect(hoverAt(position(uri))).resolves.toBe('');
      await expect(definitionAt(position(uri))).resolves.toBeUndefined();
    }
    expect(invoke).not.toHaveBeenCalled();
  });

  test('another file still reaches it', async () => {
    await hoverAt(position('file:///w/a.ts'));
    await requestFeature('provideRenameEdits' as never, {handle: 1, uri: 'file:///w/a.ts'});
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
