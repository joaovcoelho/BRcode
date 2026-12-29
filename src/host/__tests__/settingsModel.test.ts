/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockStorage: {[key: string]: unknown} = {};
const mockUpdate = jest.fn((..._args: unknown[]) => Promise.resolve());
jest.mock('../configuration', () => ({
  getConfiguration: () => null,
  updateConfiguration: (...args: unknown[]) => mockUpdate(...args),
  storageGet: (key: string) => mockStorage[key] ?? null,
  storageSet: (key: string, value: unknown) => {
    mockStorage[key] = value;
    return Promise.resolve();
  },
}));
const mockInvoke = jest.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve(undefined));
jest.mock('../extHost', () => ({invokeMainThread: (...args: unknown[]) => mockInvoke(...args)}));

import {cachedSettingsModel, loadSettingsModel, writeSetting} from '../settingsModel';

const MODEL = {
  toc: [{id: 'brcode', label: 'BRcode', settings: ['brcode.layout.mode'], children: []}],
  settings: [{key: 'brcode.layout.mode', title: 'Brcode › Layout: Mode', type: 'string', default: 'auto'}],
};

beforeEach(() => {
  delete mockStorage['settings.model'];
  mockInvoke.mockReset();
});

test('the model from the extension host is cached and renders when the host is gone', async () => {
  mockInvoke.mockResolvedValueOnce(MODEL);
  expect((await loadSettingsModel())!.settings[0].title).toBe('BRcode › Layout: Mode');
  mockInvoke.mockResolvedValue(undefined);
  await expect(loadSettingsModel()).resolves.toBeUndefined();
  expect(cachedSettingsModel().settings.map(s => s.key)).toEqual(['brcode.layout.mode']);
});

test('without a cached model the old rows are the fallback', () => {
  const model = cachedSettingsModel();
  expect(model.toc.map(node => node.label)).toEqual(['Commonly Used']);
  expect(model.settings).toHaveLength(15);
});

test('a failed write keeps the old value and tells the extension host nothing', async () => {
  const def = {key: 'myExt.count', title: 'Count', extensionId: 'pub.ext', userValue: 1};
  mockUpdate.mockRejectedValueOnce(new Error('settings.json has errors; not saved'));
  await expect(writeSetting(def, 2)).rejects.toThrow('not saved');
  expect(def.userValue).toBe(1);
  expect(mockInvoke).not.toHaveBeenCalled();
});
