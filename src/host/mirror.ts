/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {MirrorStatNative, Spec as NativeFsSpec} from '../../specs/NativeBRCoreFS';
import {posixRootPath} from '../core/files';
import {getPublishedIdentity, type WorkspaceIdentity} from '../core/workspace';

// KTD4: three-way, manifest-based mirror between the SAF tree and posixRoot.
// Pure logic over MirrorFs; Kotlin supplies the byte-level primitives.

export type MirrorStat = {size: number; mtime: number | null; isDir: boolean};
export type MirrorEntry = MirrorStat & {path: string};
export type MirrorPathError = {path: string; reason: string};
export type MirrorListing = {entries: MirrorEntry[]; errors: MirrorPathError[]};

export type MirrorFs = {
  /** Recursive listing. Rejects when the root is missing or unlistable; a failed subdir is an `errors` entry. */
  list(root: string): Promise<MirrorListing>;
  stat(root: string, rel: string): Promise<MirrorStat | null>;
  sha256(root: string, rel: string): Promise<string>;
  /**
   * Streams bytes, creating parent dirs. Resolves with the destination stat. On failure the
   * destination keeps its old bytes or is gone, never partial bytes that would read as an edit.
   */
  copy(srcRoot: string, srcRel: string, destRoot: string, destRel: string): Promise<MirrorStat>;
  /** Deletes a file or an empty dir; never recursive. */
  remove(root: string, rel: string): Promise<void>;
  mkdir(root: string, rel: string): Promise<void>;
  readText(path: string): Promise<string | null>;
  writeTextAtomic(path: string, text: string): Promise<void>;
};

export type MirrorStatusDTO = {
  policy: 'mirror' | 'posix-direct';
  posixRoot: string;
  safTreeUri: string | null;
  dirty: boolean;
  lastSyncError?: string;
  syncing?: boolean;
  progress?: {done: number; total: number; initial: boolean};
  errors?: MirrorPathError[];
  conflicts?: string[];
};

export type SyncReport = {
  errors: MirrorPathError[];
  conflicts: string[];
  aborted?: string;
  cancelled?: boolean;
};

export type SyncOptions = {isCancelled?: () => boolean};

type Side = 'saf' | 'posix';
type ManifestEntry = {
  dir?: true;
  size: number;
  safMtime: number | null;
  posixMtime: number | null;
  sha256?: string;
};
type Manifest = Record<string, ManifestEntry>;
type Seen = MirrorStat | null | 'unknown';
type Step = {path: string; s: Seen; p: Seen};
type Action =
  | {kind: 'keep'}
  | {kind: 'drop'}
  | {kind: 'record'; entry: ManifestEntry}
  | {kind: 'copy'; from: Side; stat: MirrorStat}
  | {kind: 'delete'; on: Side; dir: boolean}
  | {kind: 'conflict'; s: MirrorStat; p: MirrorStat}
  | {kind: 'error'; reason: string};
type Run = {
  fs: MirrorFs;
  roots: Record<Side, string>;
  old: Manifest;
  next: Manifest;
  report: SyncReport;
  hashes: Map<string, string>;
  isCancelled: () => boolean;
  /** Paths a block reconciled by itself, outside the plan's steps: the manifest is written for them. */
  touched: Set<string>;
};

const EXCLUDED = '.brcode/cache';
const CONFLICT_SUFFIX = '.brcode-conflict';
const DIR_ENTRY: ManifestEntry = {dir: true, size: 0, safMtime: null, posixMtime: null};
const KEEP: Action = {kind: 'keep'};

let fsImpl: MirrorFs | null = null;
let dirty = false;
let syncing = false;
let progress: MirrorStatusDTO['progress'];
let aborted: string | undefined;
let errors = new Map<string, string>();
let conflicts: string[] = [];
let stateFor: string | undefined;
let cancelRequested = false;
let tail: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

/** Swap the byte primitives (tests). Defaults to NativeBRCoreFS. */
export function registerMirror(fs?: MirrorFs): void {
  fsImpl = fs ?? null;
}

export function markMirrorDirty(): void {
  dirty = true;
}

export function subscribeMirror(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function cancelSync(): void {
  cancelRequested = true;
}

export function getMirrorStatus(): MirrorStatusDTO {
  const identity = requireIdentity();
  const status: MirrorStatusDTO = {
    policy: identity.policy,
    posixRoot: identity.posixRoot,
    safTreeUri: identity.safTreeUri,
    dirty,
    syncing,
    errors: [...errors].map(([path, reason]) => ({path, reason})),
    conflicts,
  };
  const lastSyncError =
    aborted ?? (errors.size ? `${errors.size} path(s) failed to sync` : undefined);
  if (lastSyncError) {
    status.lastSyncError = lastSyncError;
  }
  if (progress) {
    status.progress = progress;
  }
  return status;
}

/** Full three-way sync: folder open, app resume, "Sync Workspace". Lists both trees. */
export function syncWorkspace(opts: SyncOptions = {}): Promise<SyncReport> {
  const full = () => run('full', fullSteps, opts);
  return prepare ? prepare().catch(err => console.warn('[G-MIRROR] before sync', err)).then(full) : full();
}

let prepare: (() => Promise<void>) | undefined;

/** Runs before each full sync, outside its queue. */
export function beforeFullSync(fn: () => Promise<void>): void {
  prepare = fn;
}

/** Both sides of `path`, with no hash kept from an earlier look. */
async function bothSides(r: Run, path: string): Promise<{path: string; s: MirrorStat | null; p: MirrorStat | null}> {
  r.hashes.delete(`saf:${path}`);
  r.hashes.delete(`posix:${path}`);
  const [s, p] = await Promise.all([r.fs.stat(r.roots.saf, path), r.fs.stat(r.roots.posix, path)]);
  return {path, s, p};
}

/** A step whose sync copies the app's file over the folder's, whatever that holds. */
async function overFolder(r: Run, path: string) {
  const step = await bothSides(r, path);
  // Recorded as unchanged in the folder and changed in the copy, so the copy goes over it.
  delete r.old[path];
  if (step.s) {
    r.old[path] = {size: step.s.size, safMtime: step.s.mtime, posixMtime: -1, sha256: await hashOf(r, 'saf', path)};
  }
  return step;
}

/** Copies the app's file over the one in the user's folder, whatever that holds, and records it. */
export function pushFile(path: string): Promise<SyncReport> {
  return run('path', async r => [await overFolder(r, path)]);
}

export type MirrorBlock = {
  /** True when both sides hold the same file: each unchanged since the last sync, else equal hashes. */
  inSync(path: string): Promise<boolean>;
  /** syncFile's work for one path; `conflict` names the file the app's text was saved as. */
  sync(path: string): Promise<{conflict?: string}>;
  /** pushFile's work for one path. */
  push(path: string): Promise<void>;
};

/** One step of a block, with a report of its own so paths can run side by side. Throws as syncFile reports. */
async function reconcile(r: Run, step: Step): Promise<string | undefined> {
  const own: Run = {...r, report: {errors: [], conflicts: []}};
  const action = await decide(own, step);
  if (action.kind !== 'keep') {
    await apply(own, step.path, action);
    r.touched.add(step.path);
  }
  r.report.conflicts.push(...own.report.conflicts);
  return own.report.conflicts[0];
}

/**
 * Runs `job` as one mirror run: the manifest is read once before it and written once after it. A kill
 * in between leaves files the next full sync records as equal, or copies from the side that changed.
 */
export async function mirrorBlock(job: (block: MirrorBlock) => Promise<void>): Promise<void> {
  let ran = false;
  const report = await run('path', async r => {
    await job({
      async inSync(path) {
        const {s, p} = await bothSides(r, path);
        if (!s || !p || s.isDir || p.isDir) {
          return false;
        }
        const m = r.old[path];
        if (m && !(await changed(r, 'saf', path, s, m)) && !(await changed(r, 'posix', path, p, m))) {
          return true;
        }
        if (s.size !== p.size || (await hashOf(r, 'saf', path)) !== (await hashOf(r, 'posix', path))) {
          return false;
        }
        r.old[path] = r.next[path] = await entryFor(r, path, s, p);
        r.touched.add(path);
        return true;
      },
      sync: async path => ({conflict: await reconcile(r, await bothSides(r, path))}),
      push: async path => void (await reconcile(r, await overFolder(r, path))),
    });
    ran = true;
    return [];
  });
  if (!ran) {
    throw new Error(report.aborted ?? 'the folder could not be synced');
  }
}

/** True when the app's copy and the user's folder hold the same bytes. */
export async function sameOnBothSides(path: string): Promise<boolean> {
  const identity = requireIdentity();
  if (!identity.safTreeUri) {
    return true;
  }
  const fs = fsImpl ?? nativeMirrorFs();
  const [s, p] = await Promise.all([fs.sha256(identity.safTreeUri, path), fs.sha256(posixRootPath(identity), path)]);
  return s === p;
}

/** After terminal/task/SCM work: stat-walks posixRoot against the manifest, never lists SAF. */
export function syncPosix(): Promise<SyncReport> {
  return run('posix', posixSteps);
}

/** Save path: reconciles one workspace-relative path and nothing else. */
export function syncFile(path: string): Promise<SyncReport> {
  return run('path', async r => {
    const [s, p] = await Promise.all([
      r.fs.stat(r.roots.saf, path),
      r.fs.stat(r.roots.posix, path),
    ]);
    return [{path, s, p}];
  });
}

/** Open path: takes in what another app wrote since the last sync, and only that. The first save then has a common start. */
export function adoptFile(path: string): Promise<SyncReport> {
  return run('path', async r => {
    const [s, p] = await Promise.all([
      r.fs.stat(r.roots.saf, path),
      r.fs.stat(r.roots.posix, path),
    ]);
    const action = await decide(r, {path, s, p});
    return action.kind === 'record' || (action.kind === 'copy' && action.from === 'saf') ? [{path, s, p}] : [];
  });
}

/** Stat of a workspace-relative path on the source side (the SAF tree when mirrored). */
export function statSource(path: string): Promise<MirrorStat | null> {
  const identity = requireIdentity();
  const root = identity.safTreeUri ?? posixRootPath(identity);
  return (fsImpl ?? nativeMirrorFs()).stat(root, path);
}

function run(
  kind: 'full' | 'posix' | 'path',
  plan: (r: Run) => Promise<Step[]>,
  opts: SyncOptions = {},
): Promise<SyncReport> {
  const job = tail.then(async () => {
    const identity = requireIdentity();
    const report: SyncReport = {errors: [], conflicts: []};
    if (identity.policy === 'posix-direct' || !identity.safTreeUri) {
      dirty = false;
      return report;
    }
    if (stateFor !== identity.id) {
      stateFor = identity.id;
      errors = new Map();
      conflicts = [];
      aborted = undefined;
    }
    const posixRoot = posixRootPath(identity);
    // filesDir/workspaces/<id>.manifest.json, outside posixRoot so it is never mirrored.
    const manifestPath = `${posixRoot}.manifest.json`;
    const fs = fsImpl ?? nativeMirrorFs();
    cancelRequested = false;
    syncing = true;
    emit();
    try {
      const old = parseManifest(await fs.readText(manifestPath));
      const r: Run = {
        fs,
        roots: {saf: identity.safTreeUri, posix: posixRoot},
        old,
        next: {...old},
        report,
        hashes: new Map(),
        touched: new Set(),
        isCancelled: () => cancelRequested || opts.isCancelled?.() === true,
      };
      const steps = await plan(r);
      const initial = kind === 'full' && Object.keys(old).length === 0;
      const done = await execute(r, steps, (n, total) => {
        if (kind === 'full') {
          progress = {done: n, total, initial};
          emit();
        }
      });
      if (done) {
        if (steps.length || r.touched.size) {
          await fs.writeTextAtomic(manifestPath, JSON.stringify({version: 1, entries: r.next}));
        }
      } else {
        // Partially mirrored: never report "Synced", and a cancelled save stays dirty.
        report.aborted = 'Sync cancelled';
      }
      aborted = report.aborted;
      if (kind === 'full') {
        errors = new Map();
      } else {
        for (const path of [...steps.map(step => step.path), ...r.touched]) {
          errors.delete(path);
        }
      }
      for (const e of report.errors) {
        errors.set(e.path, e.reason);
      }
      conflicts = report.conflicts;
      if (done && kind !== 'path' && report.errors.length === 0) {
        dirty = false;
      }
    } catch (err) {
      report.aborted = message(err);
      aborted = report.aborted;
    } finally {
      syncing = false;
      progress = undefined;
      emit();
    }
    console.log(
      '[G-MIRROR]',
      kind,
      JSON.stringify({errors: report.errors.length, conflicts: report.conflicts, aborted: report.aborted}),
    );
    return report;
  });
  tail = job.catch(() => {});
  return job;
}

async function fullSteps(r: Run): Promise<Step[]> {
  const [saf, posix] = await Promise.all([r.fs.list(r.roots.saf), r.fs.list(r.roots.posix)]);
  r.report.errors.push(...saf.errors, ...posix.errors);
  const sMap = byPath(saf.entries);
  const pMap = byPath(posix.entries);
  const paths = new Set([...sMap.keys(), ...pMap.keys(), ...Object.keys(r.old)]);
  return [...paths]
    .filter(path => !excluded(path))
    .map(path => ({
      path,
      s: seen(path, sMap, saf.errors),
      p: seen(path, pMap, posix.errors),
    }));
}

async function posixSteps(r: Run): Promise<Step[]> {
  const posix = await r.fs.list(r.roots.posix);
  r.report.errors.push(...posix.errors);
  const pMap = byPath(posix.entries);
  const candidates: string[] = [];
  for (const [path, p] of pMap) {
    const m = r.old[path];
    if (!m || (await changed(r, 'posix', path, p, m))) {
      candidates.push(path);
    }
  }
  candidates.push(...Object.keys(r.old).filter(path => !pMap.has(path)));
  const steps: Step[] = [];
  for (const path of candidates) {
    const p = seen(path, pMap, posix.errors);
    if (excluded(path) || p === 'unknown') {
      continue;
    }
    try {
      steps.push({path, s: await r.fs.stat(r.roots.saf, path), p});
    } catch (err) {
      fail(r, path, err);
    }
  }
  return steps;
}

/** Returns false when cancelled; the manifest must then stay untouched. */
async function execute(
  r: Run,
  steps: Step[],
  onProgress: (done: number, total: number) => void,
): Promise<boolean> {
  const work: Array<{path: string; action: Action}> = [];
  for (const step of steps) {
    try {
      const action = await decide(r, step);
      if (action.kind !== 'keep') {
        work.push({path: step.path, action});
      }
    } catch (err) {
      fail(r, step.path, err);
    }
  }
  // Creates and copies parent-first, deletes child-first so dirs empty out.
  const order = [
    ...work.filter(w => w.action.kind !== 'delete').sort(byPathAsc),
    ...work.filter(w => w.action.kind === 'delete').sort(byPathAsc).reverse(),
  ];
  let done = 0;
  onProgress(done, order.length);
  for (const w of order) {
    if (r.isCancelled()) {
      r.report.cancelled = true;
      return false;
    }
    try {
      await apply(r, w.path, w.action);
    } catch (err) {
      fail(r, w.path, err);
    }
    onProgress(++done, order.length);
  }
  return true;
}

async function decide(r: Run, {path, s, p}: Step): Promise<Action> {
  if (s === 'unknown' || p === 'unknown') {
    return KEEP;
  }
  if (s && p && s.isDir !== p.isDir) {
    return {kind: 'error', reason: 'file on one side, folder on the other'};
  }
  const m = r.old[path];
  if (!s && !p) {
    return m ? {kind: 'drop'} : KEEP;
  }
  if (!m) {
    if (s && p) {
      return same(r, path, s, p);
    }
    return s ? {kind: 'copy', from: 'saf', stat: s} : {kind: 'copy', from: 'posix', stat: p as MirrorStat};
  }
  const sChanged = s ? await changed(r, 'saf', path, s, m) : false;
  const pChanged = p ? await changed(r, 'posix', path, p, m) : false;
  if (s && p) {
    if (sChanged && pChanged) {
      return same(r, path, s, p);
    }
    if (sChanged) {
      return {kind: 'copy', from: 'saf', stat: s};
    }
    return pChanged ? {kind: 'copy', from: 'posix', stat: p} : KEEP;
  }
  // Present on one side only: a delete only when that side is unchanged since the manifest.
  if (s) {
    return sChanged ? {kind: 'copy', from: 'saf', stat: s} : {kind: 'delete', on: 'saf', dir: s.isDir};
  }
  const ps = p as MirrorStat;
  return pChanged ? {kind: 'copy', from: 'posix', stat: ps} : {kind: 'delete', on: 'posix', dir: ps.isDir};
}

async function same(r: Run, path: string, s: MirrorStat, p: MirrorStat): Promise<Action> {
  if (s.isDir) {
    return {kind: 'record', entry: DIR_ENTRY};
  }
  if (s.size === p.size && (await hashOf(r, 'saf', path)) === (await hashOf(r, 'posix', path))) {
    return {kind: 'record', entry: await entryFor(r, path, s, p)};
  }
  return {kind: 'conflict', s, p};
}

async function changed(r: Run, side: Side, path: string, st: MirrorStat, m: ManifestEntry): Promise<boolean> {
  if (st.isDir || m.dir) {
    return st.isDir !== (m.dir === true);
  }
  if (st.size !== m.size) {
    return true;
  }
  const was = side === 'saf' ? m.safMtime : m.posixMtime;
  if (st.mtime != null && was != null) {
    return st.mtime !== was;
  }
  // No mtime from the provider: the content hash decides. No hash recorded = changed (never delete on doubt).
  return !m.sha256 || (await hashOf(r, side, path)) !== m.sha256;
}

async function apply(r: Run, path: string, action: Action): Promise<void> {
  switch (action.kind) {
    case 'drop':
      delete r.next[path];
      return;
    case 'record':
      r.next[path] = action.entry;
      return;
    case 'error':
      throw new Error(action.reason);
    case 'copy':
      await copyAcross(r, path, action.from, action.stat);
      return;
    case 'delete':
      try {
        await r.fs.remove(r.roots[action.on], path);
      } catch (err) {
        if (!action.dir) {
          throw err;
        }
        // Dir not empty on that side (new content arrived): forget it; the next full sync restores it.
      }
      delete r.next[path];
      return;
    case 'conflict': {
      if (path === '.git' || path.startsWith('.git/')) {
        // A `.brcode-conflict` copy of a ref would itself be a valid ref: POSIX (git) wins.
        await copyAcross(r, path, 'posix', action.p);
        return;
      }
      // Outside .git the SAF copy wins; the POSIX bytes survive as <name>.brcode-conflict on both sides.
      const copyPath = await freeConflictPath(r, path);
      const inSaf = await r.fs.copy(r.roots.posix, path, r.roots.saf, copyPath);
      const inPosix = await r.fs.copy(r.roots.saf, copyPath, r.roots.posix, copyPath);
      if (inSaf.size !== action.p.size || inPosix.size !== action.p.size) {
        throw new Error(`size changed while saving ${copyPath}`);
      }
      r.next[copyPath] = await entryFor(r, copyPath, inSaf, inPosix);
      r.report.conflicts.push(copyPath);
      await copyAcross(r, path, 'saf', action.s);
      return;
    }
    case 'keep':
      return;
  }
}

// First `<path>.brcode-conflict[-N]` free on both sides, so an earlier conflict copy is never overwritten.
async function freeConflictPath(r: Run, path: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = path + CONFLICT_SUFFIX + (n === 1 ? '' : `-${n}`);
    const [s, p] = await Promise.all([
      r.fs.stat(r.roots.saf, candidate),
      r.fs.stat(r.roots.posix, candidate),
    ]);
    if (!s && !p) {
      return candidate;
    }
  }
}

// Copies `path` from one side to the other and records it once present on both.
async function copyAcross(r: Run, path: string, from: Side, stat: MirrorStat): Promise<void> {
  const to: Side = from === 'saf' ? 'posix' : 'saf';
  if (stat.isDir) {
    await r.fs.mkdir(r.roots[to], path);
    r.next[path] = DIR_ENTRY;
    return;
  }
  const out = await r.fs.copy(r.roots[from], path, r.roots[to], path);
  if (out.size !== stat.size) {
    throw new Error(`size changed during copy (${stat.size} -> ${out.size} bytes)`);
  }
  r.hashes.delete(`${to}:${path}`);
  r.next[path] = from === 'saf' ? await entryFor(r, path, stat, out) : await entryFor(r, path, out, stat);
}

async function entryFor(r: Run, path: string, s: MirrorStat, p: MirrorStat): Promise<ManifestEntry> {
  if (s.isDir) {
    return DIR_ENTRY;
  }
  const entry: ManifestEntry = {size: s.size, safMtime: s.mtime, posixMtime: p.mtime};
  if (s.mtime == null || p.mtime == null) {
    entry.sha256 = await hashOf(r, s.mtime == null ? 'saf' : 'posix', path);
  }
  return entry;
}

async function hashOf(r: Run, side: Side, path: string): Promise<string> {
  const key = `${side}:${path}`;
  let hash = r.hashes.get(key);
  if (hash == null) {
    hash = await r.fs.sha256(r.roots[side], path);
    r.hashes.set(key, hash);
  }
  return hash;
}

function fail(r: Run, path: string, err: unknown): void {
  r.report.errors.push({path, reason: message(err)});
}

// Paths under a dir whose listing failed are "unknown" this run: no copy, no delete.
function seen(path: string, map: Map<string, MirrorStat>, errs: MirrorPathError[]): Seen {
  if (errs.some(e => path === e.path || path.startsWith(`${e.path}/`))) {
    return 'unknown';
  }
  return map.get(path) ?? null;
}

function byPath(entries: MirrorEntry[]): Map<string, MirrorStat> {
  return new Map(entries.map(({path, ...stat}) => [path, stat]));
}

function byPathAsc(a: {path: string}, b: {path: string}): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

function excluded(path: string): boolean {
  return path === EXCLUDED || path.startsWith(`${EXCLUDED}/`);
}

function parseManifest(text: string | null): Manifest {
  if (!text) {
    return {};
  }
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed.entries === 'object' ? parsed.entries : {};
  } catch {
    // An empty manifest only ever copies or conflicts; it never deletes.
    return {};
  }
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function emit(): void {
  for (const fn of listeners) {
    fn();
  }
}

function nativeMirrorFs(): MirrorFs {
  const n: NativeFsSpec = require('../../specs/NativeBRCoreFS').default;
  const fix = (s: MirrorStatNative): MirrorStat => ({
    size: s.size,
    mtime: s.mtime > 0 ? s.mtime : null,
    isDir: s.isDir,
  });
  return {
    list: async root => {
      const listing = await n.mirrorList(root);
      return {
        entries: listing.entries.map(e => ({path: e.path, ...fix(e)})),
        errors: listing.errors,
      };
    },
    stat: async (root, rel) => {
      const s = await n.mirrorStat(root, rel);
      return s ? fix(s) : null;
    },
    sha256: (root, rel) => n.mirrorSha256(root, rel),
    copy: async (srcRoot, srcRel, destRoot, destRel) =>
      fix(await n.mirrorCopy(srcRoot, srcRel, destRoot, destRel)),
    remove: (root, rel) => n.mirrorRemove(root, rel),
    mkdir: (root, rel) => n.mirrorMkdir(root, rel),
    readText: path => n.posixReadText(path),
    writeTextAtomic: (path, text) => n.posixWriteTextAtomic(path, text),
  };
}

function requireIdentity(): WorkspaceIdentity {
  const identity = getPublishedIdentity();
  if (!identity) {
    throw new Error('no workspace');
  }
  return identity;
}
