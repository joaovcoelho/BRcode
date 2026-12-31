/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Run by Node from filesDir/bin (sibling of `node`), see src/host/glibcRuntime.ts. Only the full APK
 * carries this file, so the Debian addresses live here and not in the app's JavaScript.
 *   glibc-unpack.js mirrors                                  -> stdout the addresses the debs come from, as JSON
 *   glibc-unpack.js unpack <filesDir> <deb> <name,name,...>  copies those files out of the deb into <filesDir>/glibc.tmp/lib
 *   glibc-unpack.js commit <filesDir>                        removes <filesDir>/glibc, renames glibc.tmp to glibc
 *   glibc-unpack.js discard <filesDir>                       removes <filesDir>/glibc.tmp
 * Nothing on the device decodes xz (no tar, xz or busybox ships), so this file reads the deb itself:
 * ar archive, data.tar.xz, an LZMA2 decoder, then tar. A named file that is a symlink in the archive
 * is copied from its target. The deb is checked by sha256 before it gets here; no xz check value is verified.
 * Exit 3 with "UNPACK: <reason>" on stderr on any failure.
 */

/* eslint-disable no-bitwise -- LZMA is bit arithmetic */
const {Buffer} = require('buffer');
const fs = require('fs');
const path = require('path');

const [mode, root, deb, names] = process.argv.slice(2);

// deb.debian.org drops a version once a point release supersedes it; the snapshot archive keeps it.
const MIRRORS = ['https://deb.debian.org/debian/', 'https://snapshot.debian.org/archive/debian/20261207T000000Z/'];

try {
  if (mode === 'mirrors') {
    process.stdout.write(JSON.stringify(MIRRORS));
  } else if (mode === 'unpack' && root && deb && names) {
    unpack(root, deb, names.split(','));
  } else if (mode === 'commit' && root) {
    fs.rmSync(path.join(root, 'glibc'), {recursive: true, force: true});
    fs.renameSync(path.join(root, 'glibc.tmp'), path.join(root, 'glibc'));
  } else if (mode === 'discard' && root) {
    fs.rmSync(path.join(root, 'glibc.tmp'), {recursive: true, force: true});
  } else {
    process.stderr.write('usage: glibc-unpack.js unpack <filesDir> <deb> <names> | commit <filesDir> | discard <filesDir>\n');
    process.exit(2);
  }
} catch (err) {
  process.stderr.write(`UNPACK: ${(err && err.message) || String(err)}`);
  process.exit(3);
}

function unpack(filesDir, debFile, wanted) {
  const tar = decodeXz(dataMember(fs.readFileSync(debFile)));
  const entries = tarIndex(tar);
  const libDir = path.join(filesDir, 'glibc.tmp', 'lib');
  fs.mkdirSync(libDir, {recursive: true});
  for (const name of wanted) {
    if (!/^[\w.+-]+$/.test(name)) {
      throw new Error(`bad file name ${name}`);
    }
    let entry = [...entries.values()].find(e => path.posix.basename(e.path) === name && e.type !== 'dir');
    for (let hops = 0; entry && entry.type === 'link'; hops++) {
      if (hops > 8) {
        throw new Error(`${name}: symlink loop`);
      }
      entry = entries.get(norm(entry.target.startsWith('/') ? entry.target : path.posix.join(path.posix.dirname(entry.path), entry.target)));
    }
    if (!entry || entry.type !== 'file') {
      throw new Error(`${name} is not in ${path.basename(debFile)}`);
    }
    fs.writeFileSync(path.join(libDir, name), tar.subarray(entry.start, entry.start + entry.size), {mode: 0o755});
  }
}

function norm(p) {
  return path.posix.normalize(p).replace(/^(\.\/|\/)+/, '');
}

/** The data.tar.xz bytes of a deb (ar archive). */
function dataMember(buf) {
  if (buf.toString('latin1', 0, 8) !== '!<arch>\n') {
    throw new Error('not a deb');
  }
  for (let pos = 8; pos + 60 <= buf.length; ) {
    const name = buf.toString('latin1', pos, pos + 16).trim().replace(/\/$/, '');
    const size = Number(buf.toString('latin1', pos + 48, pos + 58));
    if (!Number.isInteger(size) || pos + 60 + size > buf.length) {
      throw new Error('truncated deb');
    }
    if (name.startsWith('data.tar.')) {
      if (name !== 'data.tar.xz') {
        throw new Error(`unsupported deb data member ${name}`);
      }
      return buf.subarray(pos + 60, pos + 60 + size);
    }
    pos += 60 + size + (size & 1);
  }
  throw new Error('deb has no data.tar.xz');
}

/** path -> {type: file|dir|link, start, size, target} for a ustar/GNU tar; extended headers are skipped. */
function tarIndex(tar) {
  const entries = new Map();
  for (let pos = 0; pos + 512 <= tar.length; ) {
    if (tar[pos] === 0) {
      break;
    }
    const str = (from, len) => {
      const s = tar.toString('latin1', pos + from, pos + from + len);
      const nul = s.indexOf('\0');
      return nul < 0 ? s : s.slice(0, nul);
    };
    const size = parseInt(str(124, 12).trim() || '0', 8);
    const flag = String.fromCharCode(tar[pos + 156]);
    const prefix = str(345, 155);
    const full = norm(prefix ? `${prefix}/${str(0, 100)}` : str(0, 100));
    if (flag === '0' || flag === '\0') {
      entries.set(full, {path: full, type: 'file', start: pos + 512, size});
    } else if (flag === '2') {
      entries.set(full, {path: full, type: 'link', target: str(157, 100)});
    } else if (flag === '5') {
      entries.set(full, {path: full, type: 'dir'});
    }
    pos += 512 + Math.ceil(size / 512) * 512;
  }
  return entries;
}

/** An .xz stream of LZMA2 blocks (what dpkg-deb writes) into one Buffer. */
function decodeXz(xz) {
  if (xz.toString('latin1', 0, 6) !== '\xfd7zXZ\0') {
    throw new Error('data.tar.xz is not an xz stream');
  }
  const checkSize = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64][xz[7] & 15];
  let out = Buffer.alloc(Math.max(xz.length * 6, 1 << 20));
  let outLen = 0;
  let pos = 12;
  while (xz[pos] !== 0) {
    const header = (xz[pos] + 1) * 4;
    const flags = xz[pos + 1];
    let p = pos + 2;
    const varint = () => {
      let v = 0;
      for (let shift = 0; ; shift += 7) {
        const b = xz[p++];
        v += (b & 0x7f) * 2 ** shift;
        if (!(b & 0x80)) {
          return v;
        }
      }
    };
    if (flags & 0x40) {
      varint();
    }
    if (flags & 0x80) {
      varint();
    }
    if ((flags & 3) !== 0 || varint() !== 0x21) {
      throw new Error('unsupported xz filter (only LZMA2)');
    }
    pos += header;
    const block = lzma2(xz, pos, out, outLen);
    out = block.out;
    outLen = block.outLen;
    pos = block.end;
    pos += (4 - ((pos - block.start) & 3)) & 3;
    pos += checkSize;
    if (pos >= xz.length) {
      throw new Error('truncated xz stream');
    }
  }
  return out.subarray(0, outLen);
}

/** One LZMA2 block from xz[start]: appends to `out`; dictionary position counts from this block's start. */
function lzma2(xz, start, out, outLen) {
  let pos = start;
  let base = outLen;
  let lc = 0;
  let lp = 0;
  let pb = 0;
  let probs = null;
  let state = 0;
  let rep0 = 0;
  let rep1 = 0;
  let rep2 = 0;
  let rep3 = 0;
  const grow = need => {
    if (outLen + need > out.length) {
      const bigger = Buffer.alloc(Math.max(out.length * 2, outLen + need));
      out.copy(bigger, 0, 0, outLen);
      out = bigger;
    }
  };
  const resetState = () => {
    probs = {
      isMatch: new Uint16Array(12 << 4).fill(1024),
      isRep: new Uint16Array(12).fill(1024),
      isRepG0: new Uint16Array(12).fill(1024),
      isRepG1: new Uint16Array(12).fill(1024),
      isRepG2: new Uint16Array(12).fill(1024),
      isRep0Long: new Uint16Array(12 << 4).fill(1024),
      posSlot: new Uint16Array(4 << 6).fill(1024),
      posSpecial: new Uint16Array(115).fill(1024),
      align: new Uint16Array(16).fill(1024),
      matchLen: newLenProbs(),
      repLen: newLenProbs(),
      literal: new Uint16Array(0x300 << (lc + lp)).fill(1024),
    };
    state = 0;
    rep0 = rep1 = rep2 = rep3 = 0;
  };
  for (;;) {
    const control = xz[pos++];
    if (control === 0) {
      return {out, outLen, start, end: pos};
    }
    if (control === 1 || control === 2) {
      if (control === 1) {
        base = outLen;
      }
      const size = ((xz[pos] << 8) | xz[pos + 1]) + 1;
      pos += 2;
      grow(size);
      xz.copy(out, outLen, pos, pos + size);
      outLen += size;
      pos += size;
      continue;
    }
    if (control < 0x80) {
      throw new Error('bad LZMA2 control byte');
    }
    const unpackSize = ((control & 0x1f) << 16) + ((xz[pos] << 8) | xz[pos + 1]) + 1;
    const packSize = ((xz[pos + 2] << 8) | xz[pos + 3]) + 1;
    pos += 4;
    const reset = (control >> 5) & 3;
    if (reset === 3) {
      base = outLen;
    }
    if (reset >= 2) {
      const props = xz[pos++];
      lc = props % 9;
      lp = Math.floor(props / 9) % 5;
      pb = Math.floor(props / 45);
      if (lc + lp > 4) {
        throw new Error('bad LZMA properties');
      }
    }
    if (reset >= 1) {
      resetState();
    } else if (!probs) {
      throw new Error('LZMA chunk before its properties');
    }
    grow(unpackSize);
    // range decoder over xz[pos .. pos+packSize)
    const end = pos + packSize;
    let range = 0xffffffff;
    let code = ((xz[pos + 1] << 24) | (xz[pos + 2] << 16) | (xz[pos + 3] << 8) | xz[pos + 4]) >>> 0;
    let ip = pos + 5;
    const norm8 = () => {
      if (range < 0x1000000) {
        range = (range << 8) >>> 0;
        code = ((code << 8) | xz[ip++]) >>> 0;
      }
    };
    const bit = (arr, i) => {
      const p = arr[i];
      const bound = (range >>> 11) * p;
      let b;
      if (code < bound) {
        range = bound;
        arr[i] = p + ((2048 - p) >> 5);
        b = 0;
      } else {
        range -= bound;
        code -= bound;
        arr[i] = p - (p >> 5);
        b = 1;
      }
      norm8();
      return b;
    };
    const tree = (arr, off, bits) => {
      let m = 1;
      for (let i = 0; i < bits; i++) {
        m = (m << 1) | bit(arr, off + m);
      }
      return m - (1 << bits);
    };
    const reverseTree = (arr, off, bits) => {
      let m = 1;
      let sym = 0;
      for (let i = 0; i < bits; i++) {
        const b = bit(arr, off + m);
        m = (m << 1) | b;
        sym |= b << i;
      }
      return sym;
    };
    const direct = bits => {
      let r = 0;
      for (let i = 0; i < bits; i++) {
        range >>>= 1;
        let b = 0;
        if (code >= range) {
          code -= range;
          b = 1;
        }
        r = ((r << 1) | b) >>> 0;
        norm8();
      }
      return r;
    };
    const length = (lens, posState) => {
      if (!bit(lens.choice, 0)) {
        return tree(lens.low, posState << 3, 3);
      }
      if (!bit(lens.choice, 1)) {
        return 8 + tree(lens.mid, posState << 3, 3);
      }
      return 16 + tree(lens.high, 0, 8);
    };
    const target = outLen + unpackSize;
    const posMask = (1 << pb) - 1;
    const litMask = (1 << lp) - 1;
    while (outLen < target) {
      const posState = (outLen - base) & posMask;
      if (!bit(probs.isMatch, (state << 4) + posState)) {
        const prev = outLen > base ? out[outLen - 1] : 0;
        const lit = 0x300 * ((((outLen - base) & litMask) << lc) + (prev >> (8 - lc)));
        let sym = 1;
        if (state >= 7) {
          let matchByte = out[outLen - rep0 - 1];
          while (sym < 0x100) {
            const matchBit = (matchByte >> 7) & 1;
            matchByte <<= 1;
            const b = bit(probs.literal, lit + ((1 + matchBit) << 8) + sym);
            sym = (sym << 1) | b;
            if (matchBit !== b) {
              break;
            }
          }
        }
        while (sym < 0x100) {
          sym = (sym << 1) | bit(probs.literal, lit + sym);
        }
        out[outLen++] = sym & 0xff;
        state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
        continue;
      }
      let len;
      if (!bit(probs.isRep, state)) {
        rep3 = rep2;
        rep2 = rep1;
        rep1 = rep0;
        len = length(probs.matchLen, posState);
        state = state < 7 ? 7 : 10;
        const slot = tree(probs.posSlot, Math.min(len, 3) << 6, 6);
        if (slot < 4) {
          rep0 = slot;
        } else {
          const bits = (slot >> 1) - 1;
          let dist = ((2 | (slot & 1)) << bits) >>> 0;
          if (slot < 14) {
            dist += reverseTree(probs.posSpecial, dist - slot, bits);
          } else {
            dist += direct(bits - 4) * 16;
            dist += reverseTree(probs.align, 0, 4);
          }
          rep0 = dist;
          if (rep0 === 0xffffffff) {
            throw new Error('unexpected LZMA end marker');
          }
        }
      } else {
        if (!bit(probs.isRepG0, state)) {
          if (!bit(probs.isRep0Long, (state << 4) + posState)) {
            state = state < 7 ? 9 : 11;
            out[outLen] = out[outLen - rep0 - 1];
            outLen++;
            continue;
          }
        } else {
          let dist;
          if (!bit(probs.isRepG1, state)) {
            dist = rep1;
          } else {
            if (!bit(probs.isRepG2, state)) {
              dist = rep2;
            } else {
              dist = rep3;
              rep3 = rep2;
            }
            rep2 = rep1;
          }
          rep1 = rep0;
          rep0 = dist;
        }
        len = length(probs.repLen, posState);
        state = state < 7 ? 8 : 11;
      }
      len += 2;
      if (rep0 >= outLen - base || outLen + len > target) {
        throw new Error('corrupt LZMA data');
      }
      for (let i = 0; i < len; i++, outLen++) {
        out[outLen] = out[outLen - rep0 - 1];
      }
    }
    pos = end;
    if (ip > end) {
      throw new Error('corrupt LZMA data');
    }
  }
}

function newLenProbs() {
  return {
    choice: new Uint16Array(2).fill(1024),
    low: new Uint16Array(16 << 3).fill(1024),
    mid: new Uint16Array(16 << 3).fill(1024),
    high: new Uint16Array(256).fill(1024),
  };
}
