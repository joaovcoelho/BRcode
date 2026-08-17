/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {boot, getBootResult, resetBootForTests} from '../HeadlessHost';

jest.mock('../../../specs/NativeBRCore', () => ({
  __esModule: true,
  default: {
    getArchitecture: jest.fn(() => 'arm64-v8a'),
  },
}));

const NativeBRCore = require('../../../specs/NativeBRCore').default as {
  getArchitecture: jest.Mock;
};

describe('HeadlessHost.boot', () => {
  beforeEach(() => {
    resetBootForTests();
    NativeBRCore.getArchitecture.mockClear();
    NativeBRCore.getArchitecture.mockReturnValue('arm64-v8a');
  });

  test('returns a non-empty native architecture string', () => {
    const result = boot();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.architecture.length).toBeGreaterThan(0);
    }
  });

  test('calling boot twice is idempotent', () => {
    const first = boot();
    const second = boot();
    expect(second).toEqual(first);
    expect(NativeBRCore.getArchitecture).toHaveBeenCalledTimes(1);
    expect(getBootResult()).toEqual(first);
  });

  test('records a failure string when the native call throws', () => {
    NativeBRCore.getArchitecture.mockImplementation(() => {
      throw new Error('module missing');
    });
    const result = boot();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('module missing');
    }
  });
});
