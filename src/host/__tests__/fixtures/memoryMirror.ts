/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {FileError, type PosixFs} from '../../../core/files';
import type {MirrorFs, MirrorStat} from '../../mirror';

type Node = {dir: true; mtime: number} | {dir: false; data: Uint8Array; mtime: number};

// In-memory stand-in for the native mirror primitives. Each root (a SAF tree URI
// or a POSIX dir) is a flat map of rel path -> node, like the Kotlin side sees it.
export function memoryMirror(opts: {nullMtimeRoots?: string[]} = {}) {
  const roots = new Map<string, Map<string, Node>>();
  const texts = new Map<string, string>();
  let clock = 1000;

  const tree = (root: string) => {
    const t = roots.get(root);
    if (!t) {
      throw new Error(`ROOT_MISSING ${root}`);
    }
    return t;
  };
  const mtimeOf = (root: string, n: Node) =>
    opts.nullMtimeRoots?.includes(root) ? null : n.mtime;
  const statOf = (root: string, n: Node): MirrorStat => ({
    size: n.dir ? 0 : n.data.length,
    mtime: mtimeOf(root, n),
    isDir: n.dir,
  });
  const ensureParents = (t: Map<string, Node>, rel: string) => {
    const parts = rel.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      if (!t.has(dir)) {
        t.set(dir, {dir: true, mtime: ++clock});
      }
    }
  };

  const fs: MirrorFs = {
    async list(root) {
      const t = tree(root);
      return {
        entries: [...t].map(([path, n]) => ({path, ...statOf(root, n)})),
        errors: [],
      };
    },
    async stat(root, rel) {
      const n = tree(root).get(rel);
      return n ? statOf(root, n) : null;
    },
    async sha256(root, rel) {
      const n = tree(root).get(rel);
      if (!n || n.dir) {
        throw new Error(`NOT_FOUND ${rel}`);
      }
      return hash(n.data);
    },
    async copy(srcRoot, srcRel, destRoot, destRel) {
      const n = tree(srcRoot).get(srcRel);
      if (!n || n.dir) {
        throw new Error(`NOT_FOUND ${srcRel}`);
      }
      const dest = tree(destRoot);
      ensureParents(dest, destRel);
      const copied: Node = {dir: false, data: n.data.slice(), mtime: ++clock};
      dest.set(destRel, copied);
      return statOf(destRoot, copied);
    },
    async remove(root, rel) {
      const t = tree(root);
      const n = t.get(rel);
      if (n?.dir && [...t.keys()].some(k => k.startsWith(`${rel}/`))) {
        throw new Error(`NOT_EMPTY ${rel}`);
      }
      t.delete(rel);
    },
    async mkdir(root, rel) {
      const t = tree(root);
      ensureParents(t, rel);
      if (!t.has(rel)) {
        t.set(rel, {dir: true, mtime: ++clock});
      }
    },
    async readText(path) {
      return texts.get(path) ?? null;
    },
    async writeTextAtomic(path, text) {
      texts.set(path, text);
    },
  };

  function root(r: string) {
    if (!roots.has(r)) {
      roots.set(r, new Map());
    }
    return roots.get(r) as Map<string, Node>;
  }

  function put(r: string, rel: string, content: string | Uint8Array) {
    const t = root(r);
    ensureParents(t, rel);
    t.set(rel, {dir: false, data: typeof content === 'string' ? enc(content) : content, mtime: ++clock});
  }

  function mkdir(r: string, rel: string) {
    const t = root(r);
    ensureParents(t, rel);
    t.set(rel, {dir: true, mtime: ++clock});
  }

  function bytes(r: string, rel: string): Uint8Array | undefined {
    const n = roots.get(r)?.get(rel);
    return n && !n.dir ? n.data : undefined;
  }

  function text(r: string, rel: string): string | undefined {
    const b = bytes(r, rel);
    return b ? dec(b) : undefined;
  }

  function paths(r: string): string[] {
    return [...(roots.get(r)?.keys() ?? [])].sort();
  }

  function isDir(r: string, rel: string): boolean {
    return roots.get(r)?.get(rel)?.dir === true;
  }

  function del(r: string, rel: string) {
    const t = root(r);
    for (const k of [...t.keys()]) {
      if (k === rel || k.startsWith(`${rel}/`)) {
        t.delete(k);
      }
    }
  }

  // PosixFs view so IFileService (the editor save path) writes into the same store.
  function locate(abs: string): {r: string; rel: string} {
    const clean = abs.replace(/\/+$/, '');
    for (const r of roots.keys()) {
      if (clean === r) {
        return {r, rel: ''};
      }
      if (clean.startsWith(`${r}/`)) {
        return {r, rel: clean.slice(r.length + 1)};
      }
    }
    throw new FileError('NOT_FOUND', 'not found', abs);
  }

  const posix: PosixFs = {
    async list(abs) {
      const {r, rel} = locate(abs);
      const prefix = rel ? `${rel}/` : '';
      return [...root(r)]
        .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
        .map(([k, n]) => ({name: k.slice(prefix.length), isDirectory: n.dir}));
    },
    async read(abs) {
      const {r, rel} = locate(abs);
      const t = text(r, rel);
      if (t == null) {
        throw new FileError('NOT_FOUND', 'not found', abs);
      }
      return t;
    },
    async write(abs, t) {
      const {r, rel} = locate(abs);
      put(r, rel, t);
    },
    async stat(abs) {
      const {r, rel} = locate(abs);
      const n = rel ? roots.get(r)?.get(rel) : {dir: true as const, mtime: 0};
      if (!n) {
        throw new FileError('NOT_FOUND', 'not found', abs);
      }
      return {type: n.dir ? 'directory' : 'file', mtime: n.mtime, ctime: n.mtime, size: n.dir ? 0 : n.data.length};
    },
    async mkdir(abs) {
      try {
        const {r, rel} = locate(abs);
        if (rel) {
          mkdir(r, rel);
        }
      } catch {
        root(abs.replace(/\/+$/, ''));
      }
    },
    exists(abs) {
      try {
        const {r, rel} = locate(abs);
        return !rel || roots.get(r)?.has(rel) === true;
      } catch {
        return false;
      }
    },
    async remove(abs) {
      const {r, rel} = locate(abs);
      del(r, rel);
    },
  };

  return {fs, posix, texts, root, put, mkdir, bytes, text, paths, isDir, del};
}

export function enc(text: string): Uint8Array {
  const raw = unescape(encodeURIComponent(text));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

function dec(bytes: Uint8Array): string {
  let raw = '';
  for (let i = 0; i < bytes.length; i++) {
    raw += String.fromCharCode(bytes[i]);
  }
  try {
    return decodeURIComponent(escape(raw));
  } catch {
    return raw;
  }
}

// FNV-1a: content identity for the fake; the real side streams SHA-256 in Kotlin.
function hash(data: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${data.length}-${h.toString(16)}`;
}
