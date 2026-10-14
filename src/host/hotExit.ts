/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {toAbs} from '../core/files';

// KTD11 hot exit: open tabs and unsaved buffer text per workspace, in
// filesDir/user/hot-exit/<workspaceId>.json. Survives Back, app switch and process death.

export type HotExitTab = {uri: string; name: string};
/** Unsaved text plus the size/mtime of the file it was loaded from (mtime null = unknown). */
export type HotExitDirty = {text: string; baseSize: number; baseMtime: number | null};
export type HotExitState = {
  tabs: HotExitTab[];
  activeUri: string | null;
  dirty: Record<string, HotExitDirty>;
};
export type FileBase = {size: number; mtime: number | null};

export type HotExitIo = {
  dir: string;
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  /** Current on-disk stat of an editor uri; null when missing or unknown. */
  stat(uri: string): Promise<FileBase | null>;
};

const DELAY_MS = 500;

let ioImpl: HotExitIo | null = null;
const pending = new Map<string, HotExitState>();
let timer: ReturnType<typeof setTimeout> | undefined;
let tail: Promise<void> = Promise.resolve();

/** Swap the I/O (tests). Defaults to NativeBRCoreFS under filesDir/user. */
export function registerHotExit(next?: HotExitIo): void {
  ioImpl = next ?? null;
  pending.clear();
  clearTimeout(timer);
  timer = undefined;
  tail = Promise.resolve();
}

/** Coalesces writes: the latest state per workspace lands within 500 ms, or now when `immediate`. */
export function scheduleHotExit(workspaceId: string, state: HotExitState, immediate = false): void {
  pending.set(workspaceId, state);
  if (immediate) {
    void flushHotExit();
    return;
  }
  timer ??= setTimeout(() => void flushHotExit(), DELAY_MS);
}

export function flushHotExit(): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const jobs = [...pending];
  pending.clear();
  for (const [id, state] of jobs) {
    tail = tail
      .then(() => io().write(pathFor(id), JSON.stringify({version: 1, ...state})))
      .catch(err => console.warn('[hot-exit] write failed', err));
  }
  return tail;
}

/** Null when there is no file or it is corrupt; boot then continues with no tabs. */
export async function loadHotExit(workspaceId: string): Promise<HotExitState | null> {
  try {
    return parseHotExit(await io().read(pathFor(workspaceId)));
  } catch {
    return null;
  }
}

export function baseStat(uri: string): Promise<FileBase | null> {
  return io().stat(uri).catch(() => null);
}

/** True when the file changed on disk since the buffer's base was taken. */
export function isStale(d: HotExitDirty, now: FileBase | null): boolean {
  if (!now || now.size !== d.baseSize) {
    return true;
  }
  return d.baseMtime != null && now.mtime != null && now.mtime !== d.baseMtime;
}

export async function staleUris(dirty: Record<string, HotExitDirty>): Promise<string[]> {
  const uris = Object.keys(dirty);
  const stats = await Promise.all(uris.map(baseStat));
  return uris.filter((uri, i) => isStale(dirty[uri], stats[i]));
}

function parseHotExit(raw: string | null): HotExitState | null {
  if (!raw) {
    return null;
  }
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v) || !Array.isArray(v.tabs) || !isObj(v.dirty)) {
    return null;
  }
  const tabs = v.tabs.filter(
    (t): t is HotExitTab => isObj(t) && typeof t.uri === 'string' && typeof t.name === 'string',
  );
  const dirty: Record<string, HotExitDirty> = {};
  for (const [uri, d] of Object.entries(v.dirty)) {
    if (
      isObj(d) &&
      typeof d.text === 'string' &&
      typeof d.baseSize === 'number' &&
      (d.baseMtime === null || typeof d.baseMtime === 'number')
    ) {
      dirty[uri] = {text: d.text, baseSize: d.baseSize, baseMtime: d.baseMtime as number | null};
    }
  }
  const activeUri = typeof v.activeUri === 'string' ? v.activeUri : null;
  return {tabs: tabs.map(t => ({uri: t.uri, name: t.name})), activeUri, dirty};
}

function isObj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function pathFor(workspaceId: string): string {
  return `${io().dir}/${workspaceId}.json`;
}

function io(): HotExitIo {
  ioImpl ??= nativeIo();
  return ioImpl;
}

function nativeIo(): HotExitIo {
  // Lazy: keeps this module importable where the TurboModules are absent (Jest).
  const fs = require('../../specs/NativeBRCoreFS').default;
  const app = require('../../specs/NativeBRCoreApp').default;
  return {
    dir: `${app.appDirs().userDataPath}/hot-exit`,
    read: path => fs.posixReadText(path),
    write: (path, text) => fs.posixWriteTextAtomic(path, text),
    stat: async uri => {
      const {getWorkspaceIdentity, toFileUri} = require('./workspace');
      const {statSource} = require('./mirror');
      const identity = getWorkspaceIdentity();
      if (!identity) {
        return null;
      }
      const root = toAbs(identity.posixRoot).replace(/\/+$/, '');
      const abs = toAbs(toFileUri(uri));
      return abs.startsWith(`${root}/`) ? statSource(abs.slice(root.length + 1)) : null;
    },
  };
}
