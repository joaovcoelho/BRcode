/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ICommandService, ILogService, getServices} from '../../core';
import {VSCODE_VERSION} from '../../host/version';
import {bootHost, disposeHost} from '../HeadlessHost';

jest.mock('../../../specs/NativeBRCore', () => ({
  __esModule: true,
  default: {
    getArchitecture: jest.fn(() => 'arm64-v8a'),
  },
}));

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    appDirs: jest.fn(() => ({
      appRoot: '/files',
      tmpDir: '/cache',
      userDataPath: '/files/user',
      extensionsPath: '/files/extensions',
      nativeLibDir: '/lib',
    })),
  },
}));

jest.mock('../../../specs/NativeBRCorePty', () => ({
  __esModule: true,
  default: {
    spawn: jest.fn(),
    write: jest.fn(),
    resize: jest.fn(),
    kill: jest.fn(),
    read: jest.fn(),
    waitFor: jest.fn(() => new Promise(() => {})),
  },
}));

const NativeBRCore = require('../../../specs/NativeBRCore').default as {
  getArchitecture: jest.Mock;
};

describe('G-HOST-BOOT', () => {
  beforeEach(async () => {
    await disposeHost();
    NativeBRCore.getArchitecture.mockClear();
    NativeBRCore.getArchitecture.mockReturnValue('arm64-v8a');
  });

  afterEach(async () => {
    await disposeHost();
  });

  test('bootHost ready=true and ping is invoked once', async () => {
    const handle = await bootHost();
    expect(handle).toEqual({ready: true, vscodeVersion: VSCODE_VERSION, version: 'v0.94.1'});
    expect(NativeBRCore.getArchitecture).toHaveBeenCalledTimes(1);
    await expect(bootHost()).resolves.toEqual(handle);
    expect(NativeBRCore.getArchitecture).toHaveBeenCalledTimes(1);
  });

  test('get log and command services after boot', async () => {
    await bootHost();
    expect(getServices().get(ILogService)).toBeDefined();
    expect(getServices().get(ICommandService)).toBeDefined();
  });

  test('dispose then boot again works', async () => {
    await bootHost();
    expect(NativeBRCore.getArchitecture).toHaveBeenCalledTimes(1);
    await disposeHost();
    const handle = await bootHost();
    expect(handle.ready).toBe(true);
    expect(NativeBRCore.getArchitecture).toHaveBeenCalledTimes(2);
    expect(getServices().get(ILogService)).toBeDefined();
  });

  test('ping throw → bootHost rejects and ready is not published', async () => {
    NativeBRCore.getArchitecture.mockImplementation(() => {
      throw new Error('module missing');
    });
    await expect(bootHost()).rejects.toThrow('module missing');
    expect(() => getServices()).toThrow('host not ready');
    await expect(bootHost()).rejects.toThrow('module missing');
    expect(NativeBRCore.getArchitecture).toHaveBeenCalledTimes(1);
  });

  test('empty architecture rejects bootHost', async () => {
    NativeBRCore.getArchitecture.mockReturnValue('');
    await expect(bootHost()).rejects.toThrow('empty architecture');
    expect(() => getServices()).toThrow('host not ready');
  });
});
