/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const mockGet = jest.fn();
const mockUpdate = jest.fn();
const mockConsent = jest.fn();
const mockRestart = jest.fn();
const mockContribute = jest.fn();

jest.mock('../configuration', () => ({getConfiguration: (k: string) => mockGet(k), updateConfiguration: (...a: unknown[]) => mockUpdate(...a)}));
jest.mock('../consent', () => ({requireConsent: (f: string, u: string) => mockConsent(f, u)}));
jest.mock('../commands', () => ({contributeCommand: (...a: unknown[]) => mockContribute(...a)}));
jest.mock('../extHost', () => ({restartExtHost: () => mockRestart()}));

import {BUILD_OVERRIDES_KEY, RESET_BUILDS_COMMAND_ID, addBuildOverride, getBuildOverrides, probeBuilds, registerGlibcBuilds} from '../glibcBuilds';

const rule = {extensionId: 'pub.name', from: 'https://h/a-linux-arm64.zip', to: 'https://h/a-linux-arm64-musl.zip'};

beforeEach(() => jest.clearAllMocks());

describe('build overrides', () => {
  test('a rule is added once per extension and url; bad rows are ignored', async () => {
    mockGet.mockReturnValue([{...rule, to: 'https://old'}, {extensionId: 1}, {...rule, extensionId: 'other.ext'}]);
    await addBuildOverride(rule);
    expect(mockUpdate).toHaveBeenCalledWith(BUILD_OVERRIDES_KEY, [{...rule, extensionId: 'other.ext'}, rule], 'user');
    mockGet.mockReturnValue('nope');
    expect(getBuildOverrides()).toEqual([]);
  });

  test('the reset command clears the rules and restarts the host', async () => {
    registerGlibcBuilds();
    const [cmd, handler] = mockContribute.mock.calls[0];
    expect(cmd).toEqual({id: RESET_BUILDS_COMMAND_ID, title: 'BRcode: Reset build overrides'});
    await handler();
    expect(mockUpdate).toHaveBeenCalledWith(BUILD_OVERRIDES_KEY, undefined, 'user');
    expect(mockRestart).toHaveBeenCalled();
  });
});

describe('probeBuilds', () => {
  const options = Array.from({length: 15}, (_, i) => ({from: 'https://h/from', to: `https://h/b${i}-musl`}));

  test('keeps 2xx and 206, falls back to a ranged GET after a failed HEAD, probes at most 12', async () => {
    const calls: string[] = [];
    global.fetch = jest.fn(async (url: string, init: {method: string; headers: Record<string, string>}) => {
      calls.push(`${init.method} ${url}`);
      if (url.endsWith('b0-musl')) {
        return {status: 200};
      }
      if (url.endsWith('b1-musl')) {
        return init.method === 'HEAD' ? {status: 405} : {status: init.headers.Range === 'bytes=0-0' ? 206 : 200};
      }
      throw new Error('404');
    }) as never;
    const found = await probeBuilds(options);
    expect(found.map(f => f.to)).toEqual(['https://h/b0-musl', 'https://h/b1-musl']);
    expect(found[0].label).toBe('musl');
    expect(calls.filter(c => c.startsWith('HEAD'))).toHaveLength(12);
  });

  test('without network consent nothing is requested', async () => {
    mockConsent.mockImplementation(() => {
      throw new Error('no consent');
    });
    global.fetch = jest.fn() as never;
    expect(await probeBuilds(options)).toEqual([]);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
