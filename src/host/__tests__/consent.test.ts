/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {bootServices, disposeServices} from '../../core';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {getConfiguration, updateConfiguration} from '../configuration';
import {
  consentKey,
  networkConsent,
  requireConsent,
  setNetworkConsent,
  subscribeNetworkConsent,
} from '../consent';

describe('network consent', () => {
  beforeEach(() => {
    bootServices();
    registerConfiguration({fs: memoryFs(new Map()), userDataPath: '/ud', posixRoot: '/ws'});
  });

  afterEach(() => {
    disposeServices();
  });

  test('unset reads as ask; allow and deny read back; other values read as ask', async () => {
    expect(networkConsent('marketplace')).toBe('ask');
    await updateConfiguration(consentKey('marketplace'), 'allow', 'user');
    expect(networkConsent('marketplace')).toBe('allow');
    await updateConfiguration(consentKey('marketplace'), 'deny', 'user');
    expect(networkConsent('marketplace')).toBe('deny');
    for (const v of ['yes', 'ALLOW', true, 1, null]) {
      await updateConfiguration(consentKey('marketplace'), v, 'user');
      expect(networkConsent('marketplace')).toBe('ask');
    }
  });

  test('a workspace-layer allow does not grant consent', async () => {
    // The configuration module has user and workspace layers only (no folder layer).
    await updateConfiguration(consentKey('marketplace'), 'allow', 'workspace');
    expect(networkConsent('marketplace')).toBe('ask');
    expect(() => requireConsent('marketplace', 'https://registry.test/x')).toThrow(
      expect.objectContaining({code: 'NoConsent'}),
    );
  });

  test('a workspace-layer allow does not override a user-layer deny', async () => {
    await setNetworkConsent('marketplace', 'deny');
    await updateConfiguration(consentKey('marketplace'), 'allow', 'workspace');
    expect(networkConsent('marketplace')).toBe('deny');
  });

  test('setNetworkConsent writes the user layer and notifies only that feature; unsubscribe stops calls', async () => {
    const mine = jest.fn();
    const other = jest.fn();
    const off = subscribeNetworkConsent('marketplace', mine);
    subscribeNetworkConsent('updates', other);

    await setNetworkConsent('marketplace', 'allow');
    expect(getConfiguration(consentKey('marketplace'), 'user')).toBe('allow');
    expect(getConfiguration(consentKey('marketplace'), 'workspace')).toBeNull();
    expect(mine).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();

    off();
    await setNetworkConsent('marketplace', 'deny');
    expect(mine).toHaveBeenCalledTimes(1);
    expect(networkConsent('marketplace')).toBe('deny');
  });

  test('requireConsent throws NoConsent for ask and deny', async () => {
    const url = 'https://registry.test/x';
    expect(() => requireConsent('marketplace', url)).toThrow(expect.objectContaining({code: 'NoConsent'}));
    await setNetworkConsent('marketplace', 'deny');
    expect(() => requireConsent('marketplace', url)).toThrow(expect.objectContaining({code: 'NoConsent'}));
  });

  test('requireConsent when allowed: Insecure for http, passes for https', async () => {
    await setNetworkConsent('marketplace', 'allow');
    expect(() => requireConsent('marketplace', 'http://registry.test/x')).toThrow(
      expect.objectContaining({code: 'Insecure'}),
    );
    expect(() => requireConsent('marketplace', 'https://registry.test/x')).not.toThrow();
  });

  test('two features are independent', async () => {
    await setNetworkConsent('marketplace', 'allow');
    expect(networkConsent('updates')).toBe('ask');
    expect(() => requireConsent('updates', 'https://u.test/x')).toThrow(expect.objectContaining({code: 'NoConsent'}));
    await setNetworkConsent('updates', 'deny');
    expect(networkConsent('marketplace')).toBe('allow');
    expect(networkConsent('updates')).toBe('deny');
  });
});
