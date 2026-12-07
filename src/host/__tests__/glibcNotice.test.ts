/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const mockList = jest.fn();
const mockHasMusl = jest.fn();
const mockInstall = jest.fn();
const mockShow = jest.fn();

jest.mock('../extensions', () => ({listExtensions: () => mockList()}));
jest.mock('../marketplace', () => ({hasMuslBuild: (id: string) => mockHasMusl(id), installFromMarketplace: (id: string) => mockInstall(id)}));
jest.mock('../messages', () => ({showMessage: (args: unknown) => mockShow(args)}));

import {glibcNotice, glibcProgramRequest, USE_MUSL} from '../glibcNotice';

const OUT = 'brexec: /lib/ld-linux-aarch64.so.1 programs are not supported\n';
const BASE = 'Pub started a program built for glibc, which BRcode cannot run yet.';

describe('glibcNotice', () => {
  test('a glibc refusal with a musl build offers the reinstall', () => {
    expect(glibcNotice({exitCode: 126, output: OUT, extName: 'Pub', hasMusl: true})).toEqual({message: BASE, actions: [USE_MUSL]});
  });

  test('without a musl build the text asks the publisher and has no action', () => {
    expect(glibcNotice({exitCode: 126, output: OUT, extName: 'Pub', hasMusl: false})).toEqual({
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
    expect(glibcNotice({exitCode, output, extName: 'Pub', hasMusl: true})).toBeNull();
  });
});

describe('glibcProgramRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockList.mockReturnValue([{id: 'pub.name', name: 'Pub'}, {id: 'pub.two', name: 'Two'}]);
    mockHasMusl.mockResolvedValue(true);
    mockInstall.mockResolvedValue({});
  });

  test('shows the notice once per extension and reinstalls on Use musl build', async () => {
    mockShow.mockResolvedValue(0);
    const args = {extensionId: 'Pub.Name', exitCode: 126, output: OUT};
    await glibcProgramRequest(args);
    await glibcProgramRequest(args);
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({message: BASE, items: [{title: USE_MUSL, handle: 0}]}));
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
});
