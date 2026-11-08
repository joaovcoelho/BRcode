/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

jest.mock('../app', () => ({clipboard: jest.fn(), openExternal: jest.fn()}));

import {clipboard, openExternal} from '../app';
import {Alert} from 'react-native';
import {showNextRequest, usePanels} from '../../services/panels';
import {authConsent, authDeviceCode} from '../auth';

test('consent passes through the confirm answer', async () => {
  const confirm = jest.fn(async () => true);
  await expect(authConsent({extensionName: 'E', provider: 'P'}, confirm)).resolves.toBe(true);
  expect(confirm).toHaveBeenCalledWith('E', 'P', undefined);
});

test('bad args answer false without asking', async () => {
  const confirm = jest.fn(async () => true);
  await expect(authConsent({extensionName: 'E', provider: 1}, confirm)).resolves.toBe(false);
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

test('the sign-in alert names the extension and the provider', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const answer = authConsent({extensionId: 'a.b', extensionName: 'Ext', provider: 'GitHub'});
  await new Promise(resolve => setImmediate(resolve));
  expect(usePanels.getState().waiting[0].request).toMatchObject({extensionId: 'a.b', kind: 'signin', reason: 'Sign in with GitHub'});
  showNextRequest();
  await new Promise(resolve => setImmediate(resolve));
  expect(alert.mock.calls[0][0]).toBe('Ext: sign in?');
  expect(alert.mock.calls[0][1]).toBe('"Ext" wants to sign in with GitHub. It gets access to your GitHub account.');
  (alert.mock.calls[0][2] as any)[0].onPress();
  await expect(answer).resolves.toBe(false);
  alert.mockRestore();
});

test('a missing extension name reads "An extension"', async () => {
  const confirm = jest.fn(async () => true);
  await authConsent({provider: 'GitHub'}, confirm);
  expect(confirm).toHaveBeenCalledWith('An extension', 'GitHub', undefined);
});
