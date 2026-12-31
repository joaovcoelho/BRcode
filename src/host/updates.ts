/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {create} from 'zustand';
import {capabilities, installUpdate, openExternal} from './app';
import {getConfiguration} from './configuration';
import {BRCODE_VERSION} from './version';

export const UPDATE_REPO = 'joaovcoelho/BRcode';
export const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.brcode.app';

const TIMEOUT_MS = 10_000;
const MAX_BODY = 20_000;
const TAG = /^v(\d+)\.(\d+)(?:\.(\d+))?-(FULL|PLAY)$/;

export type UpdateInfo = {
  version: string;
  current: string;
  body: string;
  flavor: 'FULL' | 'PLAY';
  abi: string;
  /** Missing when the release has no APK and checksum for this device. */
  asset?: {url: string; sha256Url: string};
};

export type UpdateResult = {kind: 'available'; update: UpdateInfo} | {kind: 'current'} | {kind: 'failed'};

type Release = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  body: string | null;
  assets: Array<{name: string; browser_download_url: string}>;
};

type UpdateState = {result: UpdateResult | null; manual: boolean};
export const useUpdateStore = create<UpdateState>(() => ({result: null, manual: false}));

function parseTag(tag: string): {version: number[]; flavor: 'FULL' | 'PLAY'} | null {
  const m = TAG.exec(tag);
  return m ? {version: [+m[1], +m[2], +(m[3] ?? 0)], flavor: m[4] as 'FULL' | 'PLAY'} : null;
}

function compare(a: number[], b: number[]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

// Debug builds may allow plain http to the local test server; release builds never do.
function allowed(url: string): boolean {
  return url.startsWith('https://') || (__DEV__ && url.startsWith('http://127.0.0.1'));
}

async function feedUrl(): Promise<string> {
  const normal = `https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=30`;
  if (!__DEV__) {
    return normal;
  }
  try {
    const {appRoot} = require('../../specs/NativeBRCoreApp').default.appDirs() as {appRoot: string};
    const text: string | null = await require('../../specs/NativeBRCoreFS').default.posixReadText(`${appRoot}/update-feed-url`);
    return text?.split('\n')[0].trim() || normal;
  } catch {
    return normal;
  }
}

async function fetchText(url: string, json = false): Promise<string> {
  if (!allowed(url)) {
    throw new Error('insecure url');
  }
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: abort.signal,
      headers: json ? {Accept: 'application/vnd.github+json'} : {},
    });
    if (res.status !== 200) {
      throw new Error(`status ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export function pickUpdate(releases: Release[], flavor: 'FULL' | 'PLAY', abi: string): UpdateInfo | null {
  const current = parseTag(`v${BRCODE_VERSION}-${flavor}`)!.version;
  let best: {release: Release; version: number[]} | null = null;
  for (const release of releases) {
    const tag = release.draft || release.prerelease ? null : parseTag(release.tag_name);
    if (tag && tag.flavor === flavor && (!best || compare(tag.version, best.version) > 0)) {
      best = {release, version: tag.version};
    }
  }
  if (!best || compare(best.version, current) <= 0) {
    return null;
  }
  const {release} = best;
  const apk = release.assets.find(a => a.name === `BRcode-${release.tag_name}-${abi}.apk`);
  const sha = release.assets.find(a => a.name === `BRcode-${release.tag_name}-${abi}.apk.sha256`);
  return {
    version: best.version[2] ? best.version.join('.') : best.version.slice(0, 2).join('.'),
    current: BRCODE_VERSION,
    body: (release.body ?? '').slice(0, MAX_BODY),
    flavor,
    abi,
    asset: apk && sha ? {url: apk.browser_download_url, sha256Url: sha.browser_download_url} : undefined,
  };
}

/** Automatic: silent unless a newer version exists, and off with VS Code's update.mode. Manual: always shows a result. */
export async function checkForUpdates({manual}: {manual: boolean}): Promise<UpdateResult> {
  // Google Play updates the play edition: nothing is asked at the start, and a manual check opens the store page.
  if (!capabilities().loader) {
    if (manual) {
      await openExternal(PLAY_URL).catch(() => useUpdateStore.setState({result: {kind: 'failed'}, manual}));
    }
    return {kind: 'current'};
  }
  if (!manual && ['none', 'manual'].includes(getConfiguration('update.mode') as string)) {
    return {kind: 'current'};
  }
  let result: UpdateResult;
  try {
    const caps = capabilities();
    const releases = JSON.parse(await fetchText(await feedUrl(), true)) as Release[];
    const update = pickUpdate(releases, caps.loader ? 'FULL' : 'PLAY', caps.abi);
    result = update ? {kind: 'available', update} : {kind: 'current'};
  } catch {
    result = {kind: 'failed'};
  }
  if (manual || result.kind === 'available') {
    useUpdateStore.setState({result, manual});
  }
  return result;
}

/** Fetches the checksum, then hands the download to Android. Rejects with the native error code. */
export async function startUpdate(asset: {url: string; sha256Url: string}): Promise<void> {
  const sha256 = (await fetchText(asset.sha256Url)).trim().split(/\s+/)[0];
  await installUpdate(asset.url, sha256);
}
