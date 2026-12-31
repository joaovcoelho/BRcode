/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const mockCalls: string[] = [];
const mockUrls: string[] = [];
let mockLoader = true;
let mockBadSha: string | null = null;
let mockFailMirror = false;
let release: (() => void) | null = null;
let mockGate: Promise<void> | null = null;
let mockVersion: string | null = null;

// What the full APK's glibc-unpack.js answers.
const mockMirrors = () =>
  require('child_process').execFileSync(process.execPath, [require('path').join(__dirname, '../glibc-unpack.js'), 'mirrors'], {encoding: 'utf8'});
jest.mock('../app', () => ({capabilities: () => ({loader: mockLoader, abi: 'arm64-v8a'})}));
jest.mock('../extensions', () => ({
  downloadVsix: jest.fn(async (url: string, name: string) => {
    if (!/^[\w.-]+$/.test(name)) {
      throw new Error(`bad download name ${name}`);
    }
    mockCalls.push(`download ${name}`);
    mockUrls.push(url);
    if (mockFailMirror && url.startsWith('https://deb.debian.org/')) {
      throw new Error('Download failed: 404');
    }
    if (mockGate) {
      await mockGate;
    }
    const known = [
      ['glibc-libc6', '01f4330719fd4f65580e16ea5a0527f372fca750e8f588d26deaf09f2d3b1cf4'],
      ['glibc-libgcc-s1', '576926b283613db80168ddf76380a3bd877602778cf0d226caa7bfbfa71eacf3'],
      ['glibc-libstdcpp6', '26e138c677a985775331373828a6c286c551ff397cb735d00e2383cb273d1cb2'],
    ].find(([n]) => n === name);
    return {path: `/ext/.download-${name}.vsix`, sha256: mockBadSha ?? (known ? known[1] : '')};
  }),
  discardDownload: jest.fn(async (p: string) => {
    mockCalls.push(`discard ${p.slice(p.lastIndexOf('/') + 1)}`);
  }),
}));
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: {appDirs: () => ({appRoot: '/files'})}}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    posixReadText: jest.fn(async () => mockVersion),
    posixWriteTextAtomic: jest.fn(async (p: string) => {
      mockCalls.push(`write ${p}`);
    }),
  },
}));
jest.mock('../../../specs/NativeBRCoreProc', () => ({
  __esModule: true,
  default: {
    which: jest.fn(async (n: string) => `/files/bin/${n}`),
    execFile: jest.fn(async (file: string, args: string[]) => {
      const base = (x: string) => x.slice(x.lastIndexOf('/') + 1);
      if (args[1] === 'mirrors') {
        return {stdout: mockMirrors(), stderr: '', exitCode: 0};
      }
      mockCalls.push(file.endsWith('/brexec') ? `brexec ${args[0]} ${base(args[1])}` : `${base(args[0])} ${args[1]} ${args[2] ?? ''}`.trim());
      return {stdout: '', stderr: '', exitCode: 0};
    }),
  },
}));

import {getGlibcRuntimeState, GLIBC_RUNTIME_VERSION, installGlibcRuntime, refreshGlibcRuntime, subscribeGlibcRuntime} from '../glibcRuntime';

beforeEach(() => {
  mockCalls.length = 0;
  mockUrls.length = 0;
  mockLoader = true;
  mockBadSha = null;
  mockGate = null;
  mockVersion = null;
  mockFailMirror = false;
});

it('installs: downloads and checks 3 debs, unpacks, patches, writes VERSION, then commits', async () => {
  const seen: string[] = [];
  const off = subscribeGlibcRuntime(() => seen.push(getGlibcRuntimeState()));
  await installGlibcRuntime();
  off();
  expect(seen).toEqual(['installing', 'ready']);
  expect(mockCalls.filter(c => c.startsWith('download'))).toEqual(['download glibc-libc6', 'download glibc-libgcc-s1', 'download glibc-libstdcpp6']);
  expect(mockCalls.filter(c => c.startsWith('glibc-unpack.js unpack')).length).toBe(3);
  expect(mockCalls.filter(c => c.startsWith('brexec'))).toEqual(['brexec --patch-so ld-linux-aarch64.so.1', 'brexec --patch-so libc.so.6']);
  const iWrite = mockCalls.findIndex(c => c === 'write /files/glibc.tmp/VERSION');
  const iCommit = mockCalls.findIndex(c => c.startsWith('glibc-unpack.js commit'));
  const iLastPatch = mockCalls.map(c => c.startsWith('brexec')).lastIndexOf(true);
  expect(iLastPatch).toBeLessThan(iWrite);
  expect(iWrite).toBe(iCommit - 1);
  expect(mockCalls.filter(c => c.startsWith('discard')).length).toBe(3);
  expect(getGlibcRuntimeState()).toBe('ready');
});

it('a sha256 mismatch fails closed: no unpack, no commit, glibc.tmp discarded', async () => {
  mockBadSha = 'f'.repeat(64);
  await expect(installGlibcRuntime()).rejects.toThrow(/sha256/);
  expect(mockCalls.some(c => c.includes('unpack') && !c.includes('discard'))).toBe(false);
  expect(mockCalls.some(c => c.startsWith('glibc-unpack.js commit'))).toBe(false);
  expect(mockCalls.some(c => c.startsWith('write'))).toBe(false);
  expect(mockCalls[mockCalls.length - 1]).toBe('glibc-unpack.js discard /files');
  expect(getGlibcRuntimeState()).toBe('failed');
});

it('a 404 on the first mirror falls back to the snapshot archive, same sha256 check', async () => {
  mockFailMirror = true;
  await installGlibcRuntime();
  expect(mockUrls.slice(0, 2)).toEqual([
    'https://deb.debian.org/debian/pool/main/g/glibc/libc6_2.36-9+deb12u14_arm64.deb',
    'https://snapshot.debian.org/archive/debian/20261207T000000Z/pool/main/g/glibc/libc6_2.36-9+deb12u14_arm64.deb',
  ]);
  expect(getGlibcRuntimeState()).toBe('ready');
});

it('a patch failure fails the install and never writes VERSION', async () => {
  const proc = require('../../../specs/NativeBRCoreProc').default;
  proc.execFile.mockImplementationOnce(async () => ({stdout: '', stderr: '', exitCode: 0})); // discard
  proc.execFile.mockImplementationOnce(async () => ({stdout: mockMirrors(), stderr: '', exitCode: 0})); // mirrors
  proc.execFile.mockImplementationOnce(async () => ({stdout: '', stderr: '', exitCode: 0})); // unpack libc6
  proc.execFile.mockImplementationOnce(async () => ({stdout: '', stderr: '', exitCode: 0})); // unpack libgcc
  proc.execFile.mockImplementationOnce(async () => ({stdout: '', stderr: '', exitCode: 0})); // unpack libstdc++
  proc.execFile.mockImplementationOnce(async () => ({stdout: '', stderr: 'no sites', exitCode: 1}));
  await expect(installGlibcRuntime()).rejects.toThrow(/could not patch ld-linux-aarch64.so.1: no sites/);
  expect(mockCalls.some(c => c.startsWith('write'))).toBe(false);
  expect(getGlibcRuntimeState()).toBe('failed');
});

it('a second call while installing shares the first install', async () => {
  mockGate = new Promise(resolve => {
    release = resolve;
  });
  const first = installGlibcRuntime();
  const second = installGlibcRuntime();
  expect(second).toBe(first);
  await new Promise(r => setTimeout(r, 0));
  expect(getGlibcRuntimeState()).toBe('installing');
  release?.();
  await first;
  expect(mockCalls.filter(c => c === 'download glibc-libc6').length).toBe(1);
});

it('does nothing when VERSION already matches', async () => {
  mockVersion = `${GLIBC_RUNTIME_VERSION}\n`;
  await installGlibcRuntime();
  expect(mockCalls).toEqual([]);
  expect(getGlibcRuntimeState()).toBe('ready');
});

it('play flavor: state stays missing and install rejects', async () => {
  mockLoader = false;
  mockVersion = `${GLIBC_RUNTIME_VERSION}\n`;
  await refreshGlibcRuntime();
  await expect(installGlibcRuntime()).rejects.toThrow('Not available in this build');
  expect(mockCalls).toEqual([]);
});
