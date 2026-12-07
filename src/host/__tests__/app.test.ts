/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    clipboard: jest.fn(),
    share: jest.fn(),
    openExternal: jest.fn(),
    appDirs: jest.fn(),
    capabilities: jest.fn(),
    haptic: jest.fn(),
  },
}));

jest.mock('../configuration', () => ({getConfiguration: jest.fn()}));

import {getConfiguration} from '../configuration';
import NativeBRCoreApp from '../../../specs/NativeBRCoreApp';
import {capabilities, clipboard, haptic, openExternal, resetCapabilities, share} from '../app';

const app = NativeBRCoreApp as unknown as {
  clipboard: jest.Mock;
  share: jest.Mock;
  openExternal: jest.Mock;
  capabilities?: jest.Mock;
};

describe('G-APP', () => {
  beforeEach(() => {
    app.clipboard.mockReset();
    app.share.mockReset();
    app.openExternal.mockReset();
  });

  test('clipboard read round-trips', () => {
    app.clipboard.mockReturnValue('from clip');
    expect(clipboard()).toBe('from clip');
    expect(app.clipboard).toHaveBeenCalledWith(undefined);
  });

  test('clipboard write round-trips', () => {
    app.clipboard.mockReturnValue('hello');
    expect(clipboard('hello')).toBe('hello');
    expect(app.clipboard).toHaveBeenCalledWith('hello');
  });

  test('share round-trips', async () => {
    app.share.mockResolvedValue(undefined);
    await share('title', 'body');
    expect(app.share).toHaveBeenCalledWith('title', 'body');
  });

  test('openExternal round-trips', async () => {
    app.openExternal.mockResolvedValue(undefined);
    await openExternal('https://example.com');
    expect(app.openExternal).toHaveBeenCalledWith('https://example.com', true);
  });

  test('openExternal opens in the browser when brcode.openLinks is "browser", in app when the setting is unreadable', async () => {
    const config = getConfiguration as jest.Mock;
    config.mockReturnValue('browser');
    await openExternal('https://example.com');
    expect(app.openExternal).toHaveBeenLastCalledWith('https://example.com', false);
    config.mockImplementation(() => {
      throw new Error('no services');
    });
    await openExternal('https://example.com');
    expect(app.openExternal).toHaveBeenLastCalledWith('https://example.com', true);
  });

  test('a Play Store link skips the Custom Tab so the Play app opens it', async () => {
    (getConfiguration as jest.Mock).mockReturnValue('inApp');
    await openExternal('https://play.google.com/store/apps/details?id=com.brcode.app');
    expect(app.openExternal).toHaveBeenLastCalledWith('https://play.google.com/store/apps/details?id=com.brcode.app', false);
  });

  test.each(['intent:#Intent;end', 'file:///sdcard/x', 'content://a/b', 'tel:123', 'vscode://a/b', 'brcode://a/b', 'javascript:x'])(
    'openExternal refuses %s and never reaches native',
    async url => {
      await expect(openExternal(url)).rejects.toThrow('not allowed');
      expect(app.openExternal).not.toHaveBeenCalled();
    },
  );
});

describe('capabilities', () => {
  const native = NativeBRCoreApp as unknown as {capabilities?: jest.Mock};
  const original = native.capabilities as jest.Mock;

  beforeEach(() => {
    resetCapabilities();
    original.mockReset();
    native.capabilities = original;
  });

  afterAll(() => {
    native.capabilities = original;
    resetCapabilities();
  });

  test('capabilities reads loader from the native module once', () => {
    original.mockReturnValue({loader: true, abi: 'arm64-v8a'});
    expect(capabilities()).toEqual({loader: true, abi: 'arm64-v8a'});
    expect(capabilities()).toEqual({loader: true, abi: 'arm64-v8a'});
    expect(original).toHaveBeenCalledTimes(1);
  });

  test('capabilities is loader=false when the native method is missing or throws', () => {
    native.capabilities = undefined;
    expect(capabilities()).toEqual({loader: false, abi: 'arm64-v8a'});
    resetCapabilities();
    native.capabilities = original;
    original.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(capabilities()).toEqual({loader: false, abi: 'arm64-v8a'});
  });
});

test('haptic passes the kind to the platform, and does nothing on a native build without it', () => {
  const native = NativeBRCoreApp as unknown as {haptic?: jest.Mock};
  haptic('confirm');
  expect(native.haptic).toHaveBeenCalledWith('confirm');
  const saved = native.haptic;
  delete native.haptic;
  expect(() => haptic('reject')).not.toThrow();
  native.haptic = saved;
});
