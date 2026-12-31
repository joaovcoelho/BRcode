/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// U8b: Open VSX client (search, detail, update check) and the sha256-checked install that hands the
// download to the U8 path. Every request passes online(), which refuses without network consent
// (T4) or a non-https URL and logs "[mkt] GET <url>", so a device run can prove that no request was made.
// Consent and the registry URL are read from the user layer only: a workspace .brcode/settings.json
// (any repo the user opens) must not grant network access or swap the registry.

import {capabilities} from './app';
import {contributeCommand} from './commands';
import {getConfiguration} from './configuration';
import {
  consentKey,
  networkConsent,
  requireConsent,
  setNetworkConsent,
  subscribeNetworkConsent,
  type Consent,
} from './consent';
import {discardDownload, downloadVsix, installExtension, type ExtensionDTO} from './extensions';

export const DEFAULT_REGISTRY = 'https://open-vsx.org';
export const REGISTRY_KEY = 'brcode.marketplace.url';
const FEATURE = 'marketplace';
export const CONSENT_KEY = consentKey(FEATURE);
const PAGE = 20;

export type {Consent};
export type MarketplaceErrorCode = 'NoConsent' | 'Insecure' | 'Network' | 'Sha256Mismatch';

export type MarketplaceRow = {
  id: string;
  name: string;
  publisher: string;
  version: string;
  description: string;
  downloads: number;
  /** averageRating; undefined when nobody rated it. */
  rating?: number;
  reviews: number;
  verified: boolean;
  iconUrl?: string;
};

/** The sortBy values the Open VSX search API accepts (checked 2026-10-19; it rejects name). */
export type SortBy = 'relevance' | 'downloadCount' | 'rating' | 'timestamp';
export const SORTS: Array<{id: SortBy; label: string}> = [
  {id: 'relevance', label: 'Relevance'},
  {id: 'downloadCount', label: 'Downloads'},
  {id: 'rating', label: 'Rating'},
  {id: 'timestamp', label: 'Published date'},
];
export type SearchPage = {rows: MarketplaceRow[]; total: number};

/** `size`: VSIX bytes from a HEAD request, undefined when the registry does not say. */
export type MarketplaceDetail = MarketplaceRow & {license: string; readme: string; size?: number; platformOnly?: boolean};

type Raw = {[key: string]: unknown};

function mktError(code: MarketplaceErrorCode, message: string): Error & {code: MarketplaceErrorCode} {
  const err = new Error(message) as Error & {code: MarketplaceErrorCode};
  err.name = code;
  err.code = code;
  return err;
}

export function marketplaceConsent(): Consent {
  return networkConsent(FEATURE);
}

export function subscribeConsent(fn: () => void): () => void {
  return subscribeNetworkConsent(FEATURE, fn);
}

/**
 * Asked once (T4); stored in user settings and applied at once. The palette commands below and the
 * view's "Allow online search" change it later.
 * ponytail: a hand edit of user-settings.json applies at the next launch (the config cache is read at boot).
 */
export async function setMarketplaceConsent(consent: 'allow' | 'deny'): Promise<void> {
  await setNetworkConsent(FEATURE, consent);
}

export function registerMarketplace(): void {
  contributeCommand({id: 'brcode.marketplace.allowNetwork', title: 'Marketplace: Allow Network Access'}, () =>
    setMarketplaceConsent('allow'),
  );
  contributeCommand({id: 'brcode.marketplace.stayOffline', title: 'Marketplace: Stay Offline'}, () =>
    setMarketplaceConsent('deny'),
  );
}

export function registryUrl(): string {
  const v = getConfiguration(REGISTRY_KEY, 'user');
  return (typeof v === 'string' && v ? v : DEFAULT_REGISTRY).replace(/\/+$/, '');
}

function online(url: string): void {
  // Registry, sha256, README and VSIX URLs all pass here; the registry metadata supplies the last three.
  // requireConsent gates on the user-layer brcode.network.marketplace value and refuses non-https URLs.
  requireConsent(FEATURE, url);
  console.log(`[mkt] GET ${url}`);
}

async function get(url: string): Promise<Response> {
  online(url);
  let res: Response;
  try {
    res = await fetch(url);
  } catch (err) {
    throw mktError('Network', `offline or unreachable: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) {
    throw mktError('Network', `HTTP ${res.status} from ${url}`);
  }
  return res;
}

async function sizeOf(url: string): Promise<number | undefined> {
  try {
    online(url);
    const n = Number((await fetch(url, {method: 'HEAD'})).headers.get('content-length'));
    return n > 0 ? n : undefined;
  } catch {
    return undefined; // the size is a hint; the download itself reports failures
  }
}

function rowOf(raw: Raw): MarketplaceRow {
  const files = (raw.files ?? {}) as Raw;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    id: `${str(raw.namespace)}.${str(raw.name)}`,
    name: str(raw.displayName) || str(raw.name),
    publisher: str(raw.namespaceDisplayName) || str(raw.namespace),
    version: str(raw.version),
    description: str(raw.description),
    downloads: typeof raw.downloadCount === 'number' ? raw.downloadCount : 0,
    rating: typeof raw.averageRating === 'number' ? raw.averageRating : undefined,
    reviews: typeof raw.reviewCount === 'number' ? raw.reviewCount : 0,
    verified: raw.verified === true,
    iconUrl: str(files.icon) || undefined,
  };
}

async function metadata(id: string, platform?: string): Promise<Raw> {
  const dot = id.indexOf('.');
  const path = `${encodeURIComponent(id.slice(0, dot))}/${encodeURIComponent(id.slice(dot + 1))}`;
  const suffix = platform ? `/${encodeURIComponent(platform)}` : '';
  return (await (await get(`${registryUrl()}/api/${path}${suffix}`)).json()) as Raw;
}

export const MUSL_PLATFORM = 'alpine-arm64';

function platformsOf(raw: Raw): string[] {
  const out = new Set<string>();
  if (typeof raw.targetPlatform === 'string') {
    out.add(raw.targetPlatform);
  }
  for (const v of Array.isArray(raw.allTargetPlatformVersions) ? (raw.allTargetPlatformVersions as Raw[]) : []) {
    for (const p of v.version === raw.version && Array.isArray(v.targetPlatforms) ? v.targetPlatforms : []) {
      if (typeof p === 'string') {
        out.add(p);
      }
    }
  }
  if (raw.downloads && typeof raw.downloads === 'object') {
    Object.keys(raw.downloads).forEach(p => out.add(p));
  }
  return [...out];
}

// Builds that run on any platform: the play edition takes these first, as it cannot run native code.
const ANY_PLATFORM = ['universal', 'web'];

/**
 * Which build to install, from the extension JSON of the default download: alpine-arm64 (musl), else
 * universal, never another platform. With neither, the default download stays and `platform`
 * names what it is (for example linux-arm64). `separate`: that platform needs its own metadata request.
 * `play`: universal, else web, comes before alpine-arm64.
 */
export function pickPlatform(raw: Raw, play = false): {platform: string; separate: boolean} {
  const have = platformsOf(raw);
  const current = typeof raw.targetPlatform === 'string' ? raw.targetPlatform : 'universal';
  const order = play ? [...ANY_PLATFORM, MUSL_PLATFORM] : [MUSL_PLATFORM, 'universal'];
  const platform = order.find(p => have.includes(p)) ?? current;
  return {platform, separate: platform !== current};
}

/** Version of the registry's latest alpine-arm64 file for the extension, or null when it has none. */
export async function muslBuildVersion(id: string): Promise<string | null> {
  const raw = await metadata(id);
  return pickPlatform(raw).platform === MUSL_PLATFORM && typeof raw.version === 'string' ? raw.version : null;
}

/** PAGE rows from `offset`; an empty query browses every extension. `total` is the API's totalSize. */
export async function searchMarketplace(
  query: string,
  opts: {offset?: number; sortBy?: SortBy; sortOrder?: 'asc' | 'desc'} = {},
): Promise<SearchPage> {
  const {offset = 0, sortBy = 'relevance', sortOrder = 'desc'} = opts;
  const url = `${registryUrl()}/api/-/search?query=${encodeURIComponent(query)}&size=${PAGE}&offset=${offset}&sortBy=${sortBy}&sortOrder=${sortOrder}`;
  const body = (await (await get(url)).json()) as Raw;
  const rows = Array.isArray(body.extensions) ? body.extensions.map(e => rowOf(e as Raw)) : [];
  return {rows, total: typeof body.totalSize === 'number' ? body.totalSize : rows.length};
}

export async function getMarketplaceDetail(id: string): Promise<MarketplaceDetail> {
  const raw = await metadata(id);
  const files = (raw.files ?? {}) as Raw;
  const [readme, size] = await Promise.all([
    typeof files.readme === 'string' ? get(files.readme).then(r => r.text()) : '',
    typeof files.download === 'string' ? sizeOf(files.download) : undefined,
  ]);
  return {
    ...rowOf(raw),
    license: typeof raw.license === 'string' ? raw.license : 'unknown',
    readme,
    size,
    // play: builds for named platforms only usually mean a native program.
    platformOnly: !capabilities().loader && platformsOf(raw).length > 0 && !platformsOf(raw).some(p => ANY_PLATFORM.includes(p)),
  };
}

/** Only when the Extensions view opens (no background traffic): id -> newer registry version. */
export async function checkUpdates(installed: ExtensionDTO[]): Promise<{[id: string]: string}> {
  const out: {[id: string]: string} = {};
  if (marketplaceConsent() !== 'allow') {
    return out;
  }
  await Promise.all(
    installed.map(async ext => {
      try {
        const raw = await metadata(ext.id);
        const version = String(raw.version ?? '');
        // play has no musl build to lose: it prefers the universal one.
        const losesMusl = capabilities().loader && ext.targetPlatform === MUSL_PLATFORM && pickPlatform(raw).platform !== MUSL_PLATFORM;
        if (newer(version, ext.version) && !losesMusl) {
          out[ext.id] = version;
        }
      } catch {
        // offline or not in this registry: no Update button
      }
    }),
  );
  return out;
}

/**
 * Re-reads the metadata (verified flag, sha256) at download time, downloads the VSIX, and only
 * hands it to the U8 install path when its sha256 matches the published one. `confirm` (the U8
 * code warning) also gets the verified flag, for the "Unverified publisher" line.
 */
/** What an install is doing; `total` is 0 while the registry gives no size. */
export type InstallStep = {kind: 'downloading'; got: number; total: number} | {kind: 'installing'};

export async function installFromMarketplace(
  id: string,
  confirm?: (ext: ExtensionDTO, verified: boolean) => Promise<boolean>,
  onStep?: (step: InstallStep) => void,
): Promise<ExtensionDTO> {
  const first = await metadata(id);
  const pick = pickPlatform(first, !capabilities().loader);
  const raw = pick.separate ? await metadata(id, pick.platform) : first;
  const verified = raw.verified === true;
  const files = (raw.files ?? {}) as Raw;
  if (typeof files.download !== 'string' || typeof files.sha256 !== 'string') {
    throw mktError('Sha256Mismatch', `${id}: the registry publishes no sha256`);
  }
  const expected = (await (await get(files.sha256)).text()).trim().split(/\s+/)[0].toLowerCase();
  online(files.download);
  const dl = await downloadVsix(files.download, `${id}-${String(raw.version)}`, (got, total) =>
    onStep?.({kind: 'downloading', got, total}),
  );
  onStep?.({kind: 'installing'});
  if (dl.sha256 !== expected) {
    await discardDownload(dl.path);
    throw mktError('Sha256Mismatch', `${id}: sha256 ${dl.sha256} does not match the published ${expected}`);
  }
  return installExtension(dl.path, confirm && (ext => confirm(ext, verified)), id, pick.platform);
}

// ponytail: numeric dotted compare (as src/sidecar/extensions.ts), pre-release tags ignored.
function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) {
      return d > 0;
    }
  }
  return false;
}
