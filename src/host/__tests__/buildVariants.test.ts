/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {buildLabel, buildOptions, buildVariants} from '../buildVariants';

const AG = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app';

describe('buildVariants', () => {
  test('the Antigravity manifest gets musl and android variants', () => {
    expect(buildVariants([`${AG}/manifests/linux_arm64.json`])).toEqual([
      `${AG}/manifests/linux_arm64_musl.json`,
      `${AG}/manifests/android_arm64.json`,
    ]);
  });

  test('the Antigravity tarball combines the directory and the file rules', () => {
    const url = `${AG}/1.5.25-4542227695927296/linux-arm/cli_linux_arm64.tar.gz`;
    expect(buildVariants([url])).toEqual([
      `${AG}/1.5.25-4542227695927296/linux-arm-musl/cli_linux_arm64_musl.tar.gz`,
      `${AG}/1.5.25-4542227695927296/android-arm/cli_android_arm64.tar.gz`,
    ]);
  });

  test('linux-arm64 gets musl, alpine and android', () => {
    expect(buildVariants(['https://h.example/tool-linux-arm64.zip'])).toEqual([
      'https://h.example/tool-linux-arm64-musl.zip',
      'https://h.example/tool-alpine-arm64.zip',
      'https://h.example/tool-android-arm64.zip',
    ]);
  });

  test('rust target triples get musl', () => {
    expect(buildVariants(['https://github.com/o/r/releases/download/v1/r-aarch64-unknown-linux-gnu.tar.gz'])).toEqual([
      'https://github.com/o/r/releases/download/v1/r-aarch64-unknown-linux-musl.tar.gz',
    ]);
    expect(buildVariants(['https://h.example/r-aarch64-linux-gnu.tgz'])).toEqual(['https://h.example/r-aarch64-linux-musl.tgz']);
  });

  test('urls with no linux arm64 marker, and the originals, give nothing', () => {
    expect(buildVariants(['https://h.example/a.json', 'https://h.example/x-darwin-arm64.zip', 'https://h.example/x-linux-x64.zip'])).toEqual([]);
    expect(buildVariants(['https://h.example/x_linux_arm64_musl.tgz', 'https://h.example/x_linux_arm64.tgz'])).toEqual([
      'https://h.example/x_android_arm64.tgz',
    ]);
  });

  test('duplicates are removed and each option keeps the url it came from', () => {
    const url = 'https://h.example/x-linux-arm64.zip';
    expect(buildOptions([url, url])).toHaveLength(3);
    expect(buildOptions([url]).every(o => o.from === url)).toBe(true);
  });

  test('labels', () => {
    expect(buildLabel('https://h/x-linux-arm64-musl.zip')).toBe('musl');
    expect(buildLabel('https://h/x-alpine-arm64.zip')).toBe('Alpine');
    expect(buildLabel('https://h/x-android-arm64.zip')).toBe('Android');
  });
});
