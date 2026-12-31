/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ICommandService, ILogService, ITelemetryService, getServices} from '../../core';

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

import NativeBRCore from '../../../specs/NativeBRCore';
import {bootHost, disposeHost} from '..';
import {VSCODE_VERSION} from '../version';

const getArchitecture = NativeBRCore.getArchitecture as jest.Mock;

describe('G-HOST-BOOT', () => {
  afterEach(async () => {
    await disposeHost();
    getArchitecture.mockReset();
    getArchitecture.mockReturnValue('arm64-v8a');
  });

  test('bootHost publishes ready handle and log/command services', async () => {
    const handle = await bootHost();
    expect(handle).toEqual({ready: true, vscodeVersion: VSCODE_VERSION, version: 'v0.96.0'});
    expect(getArchitecture).toHaveBeenCalled();
    expect(getServices().get(ILogService)).toBeDefined();
    expect(getServices().get(ICommandService)).toBeDefined();
    expect(getServices().get(ITelemetryService).telemetryLevel).toBe('NONE');
    await disposeHost();
    await expect(bootHost()).resolves.toEqual(handle);
  });

  test('architecture ping failure does not publish ready', async () => {
    getArchitecture.mockImplementation(() => {
      throw new Error('no abi');
    });
    await expect(bootHost()).rejects.toThrow('no abi');
    expect(() => getServices()).toThrow('host not ready');
  });
});
