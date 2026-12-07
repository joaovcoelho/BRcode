/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Full flavor: installs the glibc runtime brexec runs glibc programs with (filesDir/glibc, see
// android/app/src/full/c/brexec.c). The pinned Debian debs are downloaded, sha256-checked and unpacked
// by glibc-unpack.js (no xz on the device otherwise), then brexec patches the two loader libraries.

import {capabilities} from './app';
import {discardDownload, downloadVsix} from './extensions';

export type GlibcRuntimeState = 'missing' | 'installing' | 'ready' | 'failed';

export const GLIBC_RUNTIME_VERSION = '2.36-9+deb12u14';

// deb.debian.org drops a version once a point release supersedes it; the snapshot archive keeps it.
const MIRRORS = ['https://deb.debian.org/debian/', 'https://snapshot.debian.org/archive/debian/20261207T000000Z/'];
const DEBS = [
  {
    name: 'libc6',
    path: `pool/main/g/glibc/libc6_${GLIBC_RUNTIME_VERSION}_arm64.deb`,
    sha256: '01f4330719fd4f65580e16ea5a0527f372fca750e8f588d26deaf09f2d3b1cf4',
    libs: ['ld-linux-aarch64.so.1', 'libc.so.6', 'libdl.so.2', 'libm.so.6', 'libpthread.so.0', 'libresolv.so.2', 'librt.so.1'],
  },
  {
    name: 'libgcc-s1',
    path: 'pool/main/g/gcc-12/libgcc-s1_12.2.0-14+deb12u1_arm64.deb',
    sha256: '576926b283613db80168ddf76380a3bd877602778cf0d226caa7bfbfa71eacf3',
    libs: ['libgcc_s.so.1'],
  },
  {
    name: 'libstdc++6',
    path: 'pool/main/g/gcc-12/libstdc++6_12.2.0-14+deb12u1_arm64.deb',
    sha256: '26e138c677a985775331373828a6c286c551ff397cb735d00e2383cb273d1cb2',
    libs: ['libstdc++.so.6'],
  },
];
const PATCHED = ['ld-linux-aarch64.so.1', 'libc.so.6'];
const UNPACK_TIMEOUT_MS = 3 * 60 * 1000;
const PATCH_TIMEOUT_MS = 30 * 1000;

let state: GlibcRuntimeState = 'missing';
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function getGlibcRuntimeState(): GlibcRuntimeState {
  return state;
}

export function subscribeGlibcRuntime(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function setState(next: GlibcRuntimeState): void {
  if (next !== state) {
    state = next;
    listeners.forEach(fn => fn());
  }
}

type Proc = {
  which(name: string): Promise<string>;
  execFile(file: string, args: readonly string[], cwd: string, timeoutMs: number): Promise<{stdout: string; stderr: string; exitCode: number}>;
};

function loadProc(): Proc {
  return require('../../specs/NativeBRCoreProc').default;
}

function filesDir(): string {
  return (require('../../specs/NativeBRCoreApp').default as {appDirs(): {appRoot: string}}).appDirs().appRoot;
}

/** Reads filesDir/glibc/VERSION: call at startup so a runtime installed earlier shows as ready. */
export async function refreshGlibcRuntime(): Promise<void> {
  if (!capabilities().loader || getGlibcRuntimeState() === 'installing') {
    return;
  }
  let version: string | null = null;
  try {
    version = await require('../../specs/NativeBRCoreFS').default.posixReadText(`${filesDir()}/glibc/VERSION`);
  } catch {
    // unreadable: not installed
  }
  if (getGlibcRuntimeState() !== 'installing') {
    setState(version?.trim() === GLIBC_RUNTIME_VERSION ? 'ready' : state === 'failed' ? 'failed' : 'missing');
  }
}

export function installGlibcRuntime(): Promise<void> {
  if (!capabilities().loader) {
    return Promise.reject(new Error('Not available in this build'));
  }
  pending ??= run().finally(() => {
    pending = null;
  });
  return pending;
}

async function downloadFirst(path: string, name: string): ReturnType<typeof downloadVsix> {
  let last: unknown;
  for (const mirror of MIRRORS) {
    try {
      return await downloadVsix(mirror + path, name);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

async function run(): Promise<void> {
  await refreshGlibcRuntime();
  if (state === 'ready') {
    return;
  }
  setState('installing');
  const proc = loadProc();
  let root = '';
  let helper: (args: string[]) => Promise<void> = async () => {};
  try {
    root = filesDir();
    const node = await proc.which('node');
    const script = `${node.slice(0, node.lastIndexOf('/'))}/glibc-unpack.js`;
    helper = async args => {
      const res = await proc.execFile(node, [script, ...args], root, UNPACK_TIMEOUT_MS);
      if (res.exitCode !== 0) {
        throw new Error(res.stderr.trim().replace(/^UNPACK:\s*/, '') || `exit ${res.exitCode}`);
      }
    };
    await helper(['discard', root]);
    for (const deb of DEBS) {
      const dl = await downloadFirst(deb.path, `glibc-${deb.name.replace(/\+/g, 'p')}`).catch(err => {
        throw new Error(`${deb.name}: ${err instanceof Error ? err.message : String(err)}`);
      });
      try {
        if (dl.sha256 !== deb.sha256) {
          throw new Error(`${deb.name}: the download does not match its published sha256`);
        }
        await helper(['unpack', root, dl.path, deb.libs.join(',')]);
      } finally {
        await discardDownload(dl.path).catch(() => {});
      }
    }
    const brexec = await proc.which('brexec');
    for (const lib of PATCHED) {
      const res = await proc.execFile(brexec, ['--patch-so', `${root}/glibc.tmp/lib/${lib}`], root, PATCH_TIMEOUT_MS);
      if (res.exitCode !== 0) {
        throw new Error(`could not patch ${lib}: ${res.stderr.trim() || `exit ${res.exitCode}`}`);
      }
    }
    await require('../../specs/NativeBRCoreFS').default.posixWriteTextAtomic(`${root}/glibc.tmp/VERSION`, `${GLIBC_RUNTIME_VERSION}\n`);
    await helper(['commit', root]);
    setState('ready');
  } catch (err) {
    await helper(['discard', root]).catch(() => {});
    setState('failed');
    throw new Error(`Could not install the glibc runtime: ${err instanceof Error ? err.message : String(err)}`);
  }
}
