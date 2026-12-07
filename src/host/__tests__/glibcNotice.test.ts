/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const mockList = jest.fn();
const mockMuslVersion = jest.fn();
const mockInstall = jest.fn();
const mockShow = jest.fn();

jest.mock('../extensions', () => ({listExtensions: () => mockList()}));
jest.mock('../marketplace', () => ({muslBuildVersion: (id: string) => mockMuslVersion(id), installFromMarketplace: (id: string) => mockInstall(id)}));
jest.mock('../messages', () => ({showMessage: (args: unknown) => mockShow(args)}));

import {glibcNotice, glibcProgramRequest, USE_MUSL} from '../glibcNotice';

const OUT = 'brexec: /lib/ld-linux-aarch64.so.1 programs are not supported\n';
const BASE = 'Pub (pub.name 1.2.0) started a program built for glibc, which BRcode cannot run yet.';
const EXT = {extName: 'Pub', extId: 'pub.name', installed: '1.2.0'};

describe('glibcNotice', () => {
  test('a musl build of the installed version offers the reinstall', () => {
    expect(glibcNotice({exitCode: 126, output: OUT, ...EXT, muslVersion: '1.2.0'})).toEqual({
      message: `${BASE} The registry has an alpine-arm64 build of 1.2.0.`,
      actions: [USE_MUSL],
    });
  });

  test('a musl build of another version is named but not offered', () => {
    expect(glibcNotice({exitCode: 126, output: OUT, ...EXT, muslVersion: '1.3.0'})).toEqual({
      message: `${BASE} The registry has an alpine-arm64 build only for 1.3.0.`,
      actions: [],
    });
  });

  test('without a musl build the text asks the publisher and has no action', () => {
    expect(glibcNotice({exitCode: 126, output: OUT, ...EXT, muslVersion: null})).toEqual({
      message: `${BASE} Ask the publisher for an alpine-arm64 build.`,
      actions: [],
    });
  });

  test.each([
    [1, OUT],
    [126, 'sh: permission denied'],
    [126, undefined],
    [undefined, OUT],
  ])('exit %p with other output gives no notice', (exitCode, output) => {
    expect(glibcNotice({exitCode, output, ...EXT, muslVersion: '1.2.0'})).toBeNull();
  });
});

describe('glibcProgramRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockList.mockReturnValue([
      {id: 'pub.name', name: 'Pub', version: '1.2.0'},
      {id: 'pub.two', name: 'Two', version: '1.2.0'},
      {id: 'pub.three', name: 'Three', version: '1.2.0'},
    ]);
    mockMuslVersion.mockResolvedValue('1.2.0');
    mockInstall.mockResolvedValue({});
  });

  test('shows the notice once per extension and reinstalls on Use musl build', async () => {
    mockShow.mockResolvedValue(0);
    const args = {extensionId: 'Pub.Name', exitCode: 126, output: OUT};
    await glibcProgramRequest(args);
    await glibcProgramRequest(args);
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenCalledWith(
      expect.objectContaining({message: `${BASE} The registry has an alpine-arm64 build of 1.2.0.`, items: [{title: USE_MUSL, handle: 0}]}),
    );
    expect(mockInstall).toHaveBeenCalledWith('pub.name');
  });

  test('a dismissed notice installs nothing; an unknown extension or other exit shows nothing', async () => {
    mockShow.mockResolvedValue(undefined);
    await glibcProgramRequest({extensionId: 'pub.two', exitCode: 126, output: OUT});
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(mockInstall).not.toHaveBeenCalled();
    mockShow.mockClear();
    await glibcProgramRequest({extensionId: 'other.ext', exitCode: 126, output: OUT});
    await glibcProgramRequest({extensionId: 'pub.name', exitCode: 2, output: OUT});
    expect(mockShow).not.toHaveBeenCalled();
  });

  test('a registry error shows nothing and the next exit 126 tries again', async () => {
    mockShow.mockResolvedValue(undefined);
    const args = {extensionId: 'pub.three', exitCode: 126, output: OUT};
    mockMuslVersion.mockRejectedValueOnce(new Error('offline'));
    await glibcProgramRequest(args);
    expect(mockShow).not.toHaveBeenCalled();
    await glibcProgramRequest(args);
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({message: expect.stringContaining('alpine-arm64 build of 1.2.0')}));
    await glibcProgramRequest(args);
    expect(mockShow).toHaveBeenCalledTimes(1);
  });
});
