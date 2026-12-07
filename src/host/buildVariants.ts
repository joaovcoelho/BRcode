/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** One rewrite: the extension's download of `from` goes to `to`. */
export type BuildOption = {from: string; to: string};

// Each kind swaps the platform marker of a URL; the lookaheads keep a URL that already has the marker unchanged.
const KINDS: Array<Array<[RegExp, string]>> = [
  [
    [/linux_arm64(?!_musl)/g, 'linux_arm64_musl'],
    [/linux-arm64(?!-musl)/g, 'linux-arm64-musl'],
    [/\/linux-arm\//g, '/linux-arm-musl/'],
    [/aarch64-unknown-linux-gnu/g, 'aarch64-unknown-linux-musl'],
    [/aarch64-linux-gnu/g, 'aarch64-linux-musl'],
  ],
  [[/linux-arm64(?!-musl)/g, 'alpine-arm64']],
  [
    [/linux_arm64(?!_musl)/g, 'android_arm64'],
    [/linux-arm64(?!-musl)/g, 'android-arm64'],
    [/\/linux-arm\//g, '/android-arm/'],
  ],
];

/** Builds of the same download for musl, Alpine and Android, each paired with the URL it came from. */
export function buildOptions(urls: string[]): BuildOption[] {
  const seen = new Set(urls);
  const options: BuildOption[] = [];
  for (const from of urls) {
    for (const rules of KINDS) {
      const to = rules.reduce((url, [pattern, text]) => url.replace(pattern, text), from);
      if (!seen.has(to)) {
        seen.add(to);
        options.push({from, to});
      }
    }
  }
  return options;
}

export function buildVariants(urls: string[]): string[] {
  return buildOptions(urls).map(o => o.to);
}

/** The marker the user can recognise a build by. */
export function buildLabel(url: string): 'musl' | 'Alpine' | 'Android' {
  return /musl/i.test(url) ? 'musl' : /alpine/i.test(url) ? 'Alpine' : 'Android';
}
