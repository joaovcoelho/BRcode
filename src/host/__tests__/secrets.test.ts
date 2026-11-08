/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {secretGet: jest.fn(), secretSet: jest.fn(), secretDelete: jest.fn(), secretKeys: jest.fn()},
}));

import native from '../../../specs/NativeBRCoreApp';
import {secretDelete, secretGet, secretKeys, secretSet} from '../secrets';

const app = native as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  Object.values(app).forEach(fn => fn.mockReset());
});

test('bad arguments throw before the native module is called', async () => {
  await expect(secretGet({extensionId: '', key: 'k'})).rejects.toThrow('secrets: bad arguments');
  await expect(secretSet({extensionId: 'e', key: 'k', value: 1})).rejects.toThrow('secrets: bad arguments');
  await expect(secretDelete(undefined)).rejects.toThrow('secrets: bad arguments');
  await expect(secretKeys({extensionId: 5})).rejects.toThrow('secrets: bad arguments');
  Object.values(app).forEach(fn => expect(fn).not.toHaveBeenCalled());
});

test('a get maps null to undefined', async () => {
  app.secretGet.mockResolvedValueOnce(null);
  await expect(secretGet({extensionId: 'e', key: 'k'})).resolves.toBeUndefined();
});

test('a set passes the three strings', async () => {
  await secretSet({extensionId: 'e', key: 'k', value: 'v'});
  expect(app.secretSet).toHaveBeenCalledWith('e', 'k', 'v');
});
