/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const mockList = jest.fn();
const mockMuslVersion = jest.fn();
const mockInstall = jest.fn();
const mockShow = jest.fn();
const mockState = jest.fn();
const mockRefresh = jest.fn();
const mockInstallRuntime = jest.fn();
const mockProbe = jest.fn();
const mockAddOverride = jest.fn();
const mockExecute = jest.fn();
const mockPick = jest.fn();
const mockRemove = jest.fn();
const mockCaps = jest.fn();

jest.mock('../extensions', () => ({listExtensions: () => mockList()}));
const mockRefused = jest.fn();
jest.mock('../nativeNotice', () => ({nativeRefused: (ext: unknown) => mockRefused(ext)}));
jest.mock('../marketplace', () => ({muslBuildVersion: (id: string) => mockMuslVersion(id), installFromMarketplace: (id: string) => mockInstall(id)}));
jest.mock('../messages', () => ({showMessage: (args: unknown) => mockShow(args)}));
jest.mock('../glibcRuntime', () => ({getGlibcRuntimeState: () => mockState(), refreshGlibcRuntime: () => mockRefresh(), installGlibcRuntime: () => mockInstallRuntime()}));
jest.mock('../glibcBuilds', () => ({probeBuilds: (o: unknown) => mockProbe(o), addBuildOverride: (r: unknown) => mockAddOverride(r)}));
jest.mock('../commands', () => ({executeCommand: (id: string) => mockExecute(id)}));
jest.mock('../app', () => ({capabilities: () => mockCaps()}));
jest.mock('../extHost', () => ({RESTART_EXT_HOST_COMMAND_ID: 'restart.id'}));
jest.mock('../../core/extHost', () => ({extHostDirs: () => ({extensionsDir: '/files/extensions', stateDir: '/files/eh'})}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({default: {mirrorRemove: (root: string, rel: string) => mockRemove(root, rel)}}));
// The pick card: answers with the item at mockPick's index (or dismisses on undefined).
jest.mock('../quickInput', () => ({
  quickPick: (args: {closed?: boolean; items?: unknown[]}, send: (id: number, e: unknown) => void) => {
    if (!args.closed) {
      mockPick(args);
      const handle = mockPick.mock.results.at(-1)?.value;
      if (handle === undefined) {
        send(1, {event: 'hide'});
      } else {
        send(1, {event: 'selection', handles: [handle]});
        send(1, {event: 'accept'});
      }
    }
  },
}));

import {glibcNotice, glibcProgramRequest, isGlibcRefusal, INSTALL_GLIBC, OTHER_BUILDS, RESTART, USE_MUSL} from '../glibcNotice';

const OUT = 'brexec: /lib/ld-linux-aarch64.so.1 programs are not supported\n';
const MISSING = 'brexec: /lib/ld-linux-aarch64.so.1 programs need the glibc runtime (BRCODE_GLIBC_MISSING)\n';
const EXT = {extName: 'Pub', installed: '1.2.0'};
const BASE = {exitCode: 126, output: OUT, ...EXT, muslVersion: null, runtimeReady: false, canInstall: true, hasBuilds: false};
const MESSAGE = 'Pub started a program built for glibc.';

describe('isGlibcRefusal', () => {
  test.each([OUT, MISSING])('matches %p', output => {
    expect(isGlibcRefusal(126, output)).toBe(true);
  });
  test.each([[1, OUT], [126, 'sh: permission denied'], [126, undefined], [undefined, OUT]])('exit %p with %p is not a refusal', (code, output) => {
    expect(isGlibcRefusal(code, output)).toBe(false);
  });
});

describe('glibcNotice actions', () => {
  test.each([
    ['runtime missing, nothing else', {}, [INSTALL_GLIBC]],
    ['runtime ready hides the install', {runtimeReady: true}, []],
    ['play flavor hides the install', {canInstall: false}, []],
    ['musl of the installed version', {muslVersion: '1.2.0'}, [INSTALL_GLIBC, USE_MUSL]],
    ['musl of another version is not offered', {muslVersion: '1.3.0'}, [INSTALL_GLIBC]],
    ['variants found', {hasBuilds: true}, [INSTALL_GLIBC, OTHER_BUILDS]],
    ['everything', {muslVersion: '1.2.0', hasBuilds: true}, [INSTALL_GLIBC, USE_MUSL, OTHER_BUILDS]],
    ['ready with musl and variants', {runtimeReady: true, muslVersion: '1.2.0', hasBuilds: true}, [USE_MUSL, OTHER_BUILDS]],
  ])('%s', (_name, over, actions) => {
    expect(glibcNotice({...BASE, ...over})).toEqual({message: MESSAGE, actions});
  });

  test('other output gives no notice', () => {
    expect(glibcNotice({...BASE, output: 'sh: permission denied'})).toBeNull();
  });
});

describe('glibcProgramRequest', () => {
  const URL_FROM = 'https://x.example/linux-arm/cli_linux_arm64.tar.gz';
  const BUILD = {from: URL_FROM, to: 'https://x.example/linux-arm-musl/cli_linux_arm64_musl.tar.gz', label: 'musl'};
  const args = (id: string, over = {}) => ({extensionId: id, exitCode: 126, output: OUT, urls: [URL_FROM], program: '/files/eh/globalStorage/pub/cli/agent', ...over});

  beforeEach(() => {
    jest.clearAllMocks();
    mockList.mockReturnValue(Array.from({length: 12}, (_, i) => ({id: `pub.e${i}`, name: 'Pub', version: '1.2.0'})));
    mockMuslVersion.mockResolvedValue('1.2.0');
    mockInstall.mockResolvedValue({});
    mockState.mockReturnValue('missing');
    mockRefresh.mockResolvedValue('missing');
    mockCaps.mockReturnValue({loader: true});
    mockProbe.mockResolvedValue([BUILD]);
    mockInstallRuntime.mockResolvedValue(undefined);
    mockPick.mockReturnValue(0);
    mockRemove.mockResolvedValue(undefined);
  });

  test('in play, a refused start goes to the native warning, with nothing to install', async () => {
    mockCaps.mockReturnValue({loader: false});
    await glibcProgramRequest(args('pub.e11', {output: 'BRCODE_NATIVE_BLOCKED'}));
    await glibcProgramRequest(args('pub.e9', {output: 'sh: ./x: Permission denied'}));
    await glibcProgramRequest(args('pub.e8', {output: 'something else'}));
    expect(mockRefused.mock.calls.map(c => c[0].id)).toEqual(['pub.e11', 'pub.e9']);
    expect(mockShow).not.toHaveBeenCalled();
    expect(mockMuslVersion).not.toHaveBeenCalled();
  });

  test('shows the notice once per extension with the actions in order', async () => {
    mockShow.mockResolvedValue(undefined);
    await glibcProgramRequest(args('Pub.E0'));
    await glibcProgramRequest(args('Pub.E0'));
    expect(mockShow).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenCalledWith(
      expect.objectContaining({message: MESSAGE, items: [{title: INSTALL_GLIBC, handle: 0}, {title: USE_MUSL, handle: 1}, {title: OTHER_BUILDS, handle: 2}]}),
    );
    expect(mockProbe).toHaveBeenCalledWith(expect.arrayContaining([{from: URL_FROM, to: BUILD.to}]));
    expect(mockInstall).not.toHaveBeenCalled();
  });

  test('the runtime state is refreshed from disk before the install is offered', async () => {
    mockShow.mockResolvedValue(undefined);
    await glibcProgramRequest(args('pub.e10'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  test('Use musl build reinstalls from the registry', async () => {
    mockState.mockReturnValue('ready');
    mockProbe.mockResolvedValue([]);
    mockShow.mockResolvedValue(0);
    await glibcProgramRequest(args('pub.e1'));
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({items: [{title: USE_MUSL, handle: 0}]}));
    expect(mockInstall).toHaveBeenCalledWith('pub.e1');
  });

  test('Install glibc support installs, then Restart runs the restart command', async () => {
    mockShow.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
    await glibcProgramRequest(args('pub.e2'));
    expect(mockInstallRuntime).toHaveBeenCalledTimes(1);
    expect(mockShow).toHaveBeenLastCalledWith(
      expect.objectContaining({message: 'glibc support installed. Restart extensions to use it.', items: [{title: RESTART, handle: 0}]}),
    );
    expect(mockExecute).toHaveBeenCalledWith('restart.id');
  });

  test('a declined Restart does not restart; a failed install shows its message', async () => {
    mockShow.mockResolvedValueOnce(0).mockResolvedValueOnce(undefined);
    await glibcProgramRequest(args('pub.e3'));
    expect(mockExecute).not.toHaveBeenCalled();
    mockShow.mockReset().mockResolvedValueOnce(0).mockResolvedValue(undefined);
    mockInstallRuntime.mockRejectedValueOnce(new Error('disk full'));
    await glibcProgramRequest(args('pub.e4'));
    expect(mockShow).toHaveBeenLastCalledWith(expect.objectContaining({severity: 3, message: 'Pub: disk full'}));
    expect(mockExecute).not.toHaveBeenCalled();
  });

  test('Other builds: the pick stores the rule, removes the program inside the host dirs, restarts', async () => {
    mockShow.mockResolvedValue(2);
    await glibcProgramRequest(args('pub.e5'));
    expect(mockPick).toHaveBeenCalledWith(
      expect.objectContaining({items: [{handle: 0, label: 'musl cli_linux_arm64_musl.tar.gz', detail: BUILD.to}]}),
    );
    expect(mockAddOverride).toHaveBeenCalledWith({extensionId: 'pub.e5', from: URL_FROM, to: BUILD.to});
    expect(mockRemove).toHaveBeenCalledWith('/files/eh', 'globalStorage/pub/cli/agent');
    expect(mockExecute).toHaveBeenCalledWith('restart.id');
  });

  test('a dismissed pick, or a program outside the host dirs, changes nothing it must not', async () => {
    mockShow.mockResolvedValue(2);
    mockPick.mockReturnValue(undefined);
    await glibcProgramRequest(args('pub.e6'));
    expect(mockAddOverride).not.toHaveBeenCalled();
    expect(mockExecute).not.toHaveBeenCalled();
    mockPick.mockReturnValue(0);
    await glibcProgramRequest(args('pub.e7', {program: '/files/workspace/secret'}));
    expect(mockAddOverride).toHaveBeenCalledTimes(1);
    expect(mockRemove).not.toHaveBeenCalled();
    expect(mockExecute).toHaveBeenCalledWith('restart.id');
  });

  test('an unknown extension or another exit shows nothing', async () => {
    await glibcProgramRequest(args('other.ext'));
    await glibcProgramRequest(args('pub.e8', {exitCode: 2}));
    expect(mockShow).not.toHaveBeenCalled();
  });

  test('a registry error still shows the notice', async () => {
    mockShow.mockResolvedValue(undefined);
    mockMuslVersion.mockRejectedValue(new Error('offline'));
    await glibcProgramRequest(args('pub.e9'));
    expect(mockShow).toHaveBeenCalledWith(expect.objectContaining({items: [{title: INSTALL_GLIBC, handle: 0}, {title: OTHER_BUILDS, handle: 1}]}));
  });
});
