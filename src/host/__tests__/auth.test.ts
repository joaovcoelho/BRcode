/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

jest.mock('../app', () => ({clipboard: jest.fn(), openExternal: jest.fn()}));

import {clipboard, openExternal} from '../app';
import {authConsent, authDeviceCode} from '../auth';

test('consent passes through the confirm answer', async () => {
  const confirm = jest.fn(async () => true);
  await expect(authConsent({extensionName: 'E', provider: 'P'}, confirm)).resolves.toBe(true);
  expect(confirm).toHaveBeenCalledWith('E', 'P');
});

test('bad args answer false without asking', async () => {
  const confirm = jest.fn(async () => true);
  await expect(authConsent({extensionName: 1}, confirm)).resolves.toBe(false);
  expect(confirm).not.toHaveBeenCalled();
});

test('the device code action copies the code and opens the uri', async () => {
  const show = jest.fn(async (code: string, uri: string) => {
    clipboard(code);
    await openExternal(uri);
    return true;
  });
  await expect(authDeviceCode({userCode: 'C1', verificationUri: 'https://a.example'}, show)).resolves.toBe(true);
  expect(clipboard).toHaveBeenCalledWith('C1');
  expect(openExternal).toHaveBeenCalledWith('https://a.example');
});
