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
  },
}));

import NativeBRCoreApp from '../../../specs/NativeBRCoreApp';
import {clipboard, openExternal, share} from '../app';

const app = NativeBRCoreApp as unknown as {
  clipboard: jest.Mock;
  share: jest.Mock;
  openExternal: jest.Mock;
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
    expect(app.openExternal).toHaveBeenCalledWith('https://example.com');
  });
});
