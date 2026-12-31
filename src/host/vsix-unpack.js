/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Run by Node from filesDir/bin (sibling of `node`), see src/host/extensions.ts.
 *   vsix-unpack.js install <vsix> <extensionsDir>  -> stdout {id, version, dir, staging, manifest, snippets}
 *   vsix-unpack.js commit <extensionsDir> <staging> <dir>
 *   vsix-unpack.js remove <extensionsDir> <dir>
 *   vsix-unpack.js download <url> <extensionsDir> <.download-name>  -> stdout {sha256}
 *   vsix-unpack.js sweep <extensionsDir>  (removes .staging-*, .download-* and .picked-* entries)
 * Install only stages: it unzips extension/** into <extensionsDir>/.staging-<pid> (the sidecar
 * skips dot dirs). Commit, run after the user confirms, removes every installed dir of the same
 * id (older versions included) and renames staging to <publisher>.<name>-<version>; cancel is
 * `remove` of the staging dir. Download (U8b) writes the registry VSIX next to the extensions and
 * prints its sha256; the caller compares it with the published one before `install` (which deletes
 * it like a picked copy).
 * In the play edition (BRCODE_FLAVOR, set by the app) install never writes an ELF file, whatever its
 * name: Google Play forbids native code from outside the APK. In place of a program or a .node addon
 * it writes a marker, so that starting it fails with BRCODE_NATIVE_BLOCKED (brcode-node-preload.cjs);
 * a .so is left out. The result has `needsNative` when the extension cannot work without that code. A failed download prints "NETWORK: <reason>" on stderr with exit 4.
 * Any other failure removes the staging dir and prints
 * "CORRUPT_VSIX: <reason>" on stderr with exit 3.
 * Zip: central directory, STORE + DEFLATE only, rejects path escape.
 * ponytail: the whole manifest is localized from package.nls.json (English): every string that is
 * exactly %key% becomes nls[key]. Per-locale files (package.nls.<locale>.json) deferred.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Agent extensions bundle their CLI (openai.chatgpt is ~230 MB), so the VSIX streams to disk.
// A dead connection fails after STALL_MS with no data. After GRACE_MS, a download fails when its
// average speed is under MIN_BPS, or when the remaining bytes at that speed would pass MAX_MS in total.
// MAX_MS also ends any download outright, so no connection stays open for long.
const STALL_MS = Number(process.env.BRCODE_DL_STALL_MS) || 20000;
const GRACE_MS = Number(process.env.BRCODE_DL_GRACE_MS) || 20000;
const MIN_BPS = Number(process.env.BRCODE_DL_MIN_BPS) || 256 * 1024;
const MAX_MS = Number(process.env.BRCODE_DL_MAX_MS) || 10 * 60 * 1000;
// Open VSX's file server is slow per connection on a cache miss; ranges in parallel add up.
const PART_MIN_BYTES = 16 * 1024 * 1024;
const partsFor = size => Number(process.env.BRCODE_DL_PARTS) || (size >= 64 * 1024 * 1024 ? 6 : 4);
const mb = n => (n / 1048576).toFixed(1);

const [mode, a, b, c] = process.argv.slice(2);

try {
  if (mode === 'install' && a && b) {
    process.stdout.write(JSON.stringify(install(a, b)));
  } else if (mode === 'commit' && a && b && c && safeName(c, false)) {
    commit(a, b, c);
  } else if (mode === 'remove' && a && b && safeName(b, true)) {
    fs.rmSync(path.join(a, b), {recursive: true, force: true});
  } else if (mode === 'sweep' && a) {
    for (const entry of fs.existsSync(a) ? fs.readdirSync(a) : []) {
      if (/^\.(staging|download|picked)-/.test(entry)) {
        fs.rmSync(path.join(a, entry), {recursive: true, force: true});
      }
    }
  } else if (mode === 'download' && /^https?:\/\//.test(a || '') && b && c && c.startsWith('.download-') && safeName(c, true)) {
    download(a, path.join(b, c)).then(
      sha256 => process.stdout.write(JSON.stringify({sha256})),
      err => {
        fs.rmSync(path.join(b, c), {force: true});
        const cause = err && err.cause && (err.cause.code || err.cause.message);
        process.stderr.write(`NETWORK: ${(err && err.message) || String(err)}${cause ? ` (${cause})` : ''}`);
        process.exit(4);
      },
    );
  } else {
    process.stderr.write('usage: vsix-unpack.js install <vsix> <extensionsDir> | commit <extensionsDir> <staging> <dir> | remove <extensionsDir> <dir> | download <url> <extensionsDir> <.download-name> | sweep <extensionsDir>\n');
    process.exit(2);
  }
} catch (err) {
  process.stderr.write(`CORRUPT_VSIX: ${(err && err.message) || String(err)}`);
  process.exit(3);
}

function install(vsix, extensionsDir) {
  const staging = path.join(extensionsDir, `.staging-${process.pid}`);
  fs.rmSync(staging, {recursive: true, force: true});
  try {
    const buf = fs.readFileSync(vsix);
    if (path.dirname(path.resolve(vsix)) === path.resolve(extensionsDir) && /^\.(picked|download)-/.test(path.basename(vsix))) {
      fs.rmSync(vsix, {force: true}); // the document picker's copy (NativeBRCoreFS.pickDocument) or a registry download
    }
    const {natives, target, optional} = unzip(buf, staging, process.env.BRCODE_FLAVOR === 'play');
    const pkgText = readOr(path.join(staging, 'package.json'));
    if (pkgText === undefined) {
      throw new Error('no extension/package.json');
    }
    const nls = JSON.parse(readOr(path.join(staging, 'package.nls.json')) || '{}');
    const pkg = localize(JSON.parse(pkgText), nls);
    if (typeof pkg.name !== 'string' || !/^[\w.-]+$/.test(pkg.name)) {
      throw new Error('package.json has no valid name');
    }
    if (pkg.publisher !== undefined && !(typeof pkg.publisher === 'string' && /^[\w.-]+$/.test(pkg.publisher))) {
      throw new Error('package.json has an invalid publisher');
    }
    // A universal or web build is published to run on any platform, so its native files are extras.
    const needsNative = !!target && target !== 'universal' && target !== 'web' && !natives.every(file => optionalNative(staging, optional, file));
    const publisher = pkg.publisher || 'brcode';
    const version = typeof pkg.version === 'string' && /^[\w.+-]+$/.test(pkg.version) ? pkg.version : '0.0.0';
    const id = `${publisher}.${pkg.name}`;
    const snippets = [];
    const list = pkg.contributes && pkg.contributes.snippets;
    for (const row of Array.isArray(list) ? list : []) {
      const file = row && typeof row.path === 'string' && path.resolve(staging, row.path);
      const text = file && file.startsWith(staging + path.sep) ? readOr(file) : undefined;
      if (text !== undefined) {
        snippets.push({language: typeof row.language === 'string' ? row.language : '', text});
      }
    }
    const dir = `${id}-${version}`.toLowerCase();
    return {id, version, dir, staging: path.basename(staging), manifest: pkg, snippets, needsNative};
  } catch (err) {
    fs.rmSync(staging, {recursive: true, force: true});
    throw err;
  }
}

/**
 * Native code the extension can do without: a node_modules package that another one lists in
 * optionalDependencies. npm also lists the required per-platform binaries there (esbuild and others);
 * those declare `os` or `cpu`, so they do not count.
 * shortcut: any other native file in a per-platform build counts as required, until a manifest can say otherwise.
 */
function optionalNative(root, optional, file) {
  const own = /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?([^/]+)\//.exec(file);
  if (!own) {
    return false;
  }
  const dir = own[0];
  const name = dir.slice(dir.lastIndexOf('node_modules/') + 13, -1);
  try {
    const {os, cpu} = JSON.parse(readOr(path.join(root, dir, 'package.json')) || '{}');
    return !os && !cpu && optional.has(name);
  } catch {
    return false;
  }
}

/** Replaces every string that is exactly %key% with nls[key] (a string or {message}), anywhere in the manifest. */
function localize(value, nls) {
  if (typeof value === 'string') {
    const m = /^%([^%]+)%$/.exec(value);
    const msg = m && nls[m[1]];
    const text = msg && typeof msg === 'object' ? msg.message : msg;
    return typeof text === 'string' ? text : value;
  }
  if (Array.isArray(value)) {
    return value.map(v => localize(v, nls));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, localize(v, nls)]));
  }
  return value;
}

/** A plain entry name with no dot prefix, or a .staging-* dir / .download-* file when `allowStaging`. */
function safeName(name, allowStaging) {
  return !name.includes('/') && ((allowStaging && /^\.(staging|download)-/.test(name)) || !name.startsWith('.'));
}

/** Writes the VSIX to `dest` and "<received> <total>" to `dest.progress` (polled by the app). */
async function download(url, dest) {
  // The CDN Open VSX redirects to is dual-stack; the real ETIMEDOUT fix is the 2.5 s happy-eyeballs
  // attempt timeout every Node child gets (nodeEnv in ExecSupport.kt). IPv4 first skips the dead IPv6
  // attempt on networks without IPv6 (the AVD). One retry for a dropped mobile request.
  require('dns').setDefaultResultOrder('ipv4first');
  const progress = `${dest}.progress`;
  const ac = new AbortController();
  const started = Date.now();
  let reason = '';
  let received = 0;
  let total = 0;
  let shown = 0;
  const stop = why => {
    reason = why;
    ac.abort();
  };
  let stall;
  const arm = () => {
    clearTimeout(stall);
    stall = setTimeout(() => stop(`no data arrived for ${STALL_MS / 1000} s. Check the connection and try again.`), STALL_MS);
  };
  const tick = () => {
    const now = Date.now();
    if (now - shown > 500) {
      shown = now;
      fs.writeFileSync(progress, `${received} ${total}`);
    }
    const elapsed = now - started;
    const bps = received / (elapsed / 1000);
    const eta = total && bps ? elapsed + ((total - received) / bps) * 1000 : 0;
    if (elapsed > MAX_MS || (elapsed > GRACE_MS && (bps < MIN_BPS || eta > MAX_MS))) {
      const minutes = eta ? `; at this speed it would take about ${Math.ceil(eta / 60000)} min` : '';
      stop(`the connection is too slow (${(bps / 1024).toFixed(0)} KB/s, ${mb(received)}${total ? ` of ${mb(total)}` : ''} MB${minutes}). Try again on a faster connection.`);
    }
  };
  arm();
  try {
    // A HEAD that hangs or fails falls back to one plain GET.
    const headAc = new AbortController();
    const headLimit = setTimeout(() => headAc.abort(), 10000);
    ac.signal.addEventListener('abort', () => headAc.abort());
    const head = await fetch(url, {method: 'HEAD', redirect: 'follow', signal: headAc.signal})
      .catch(() => null)
      .finally(() => clearTimeout(headLimit));
    total = Number(head?.headers.get('content-length')) || 0;
    const final = head?.url || url;
    const ranged = head?.ok && /bytes/i.test(head.headers.get('accept-ranges') || '') && total >= PART_MIN_BYTES;
    const fd = fs.openSync(dest, 'w');
    try {
      if (ranged) {
        const part = async (start, end) => {
          let pos = start;
          for (let attempt = 1; ; attempt++) {
            try {
              const res = await fetch(final, {headers: {Range: `bytes=${pos}-${end - 1}`}, signal: ac.signal});
              if (res.status !== 206) {
                throw new Error('HTTP ' + res.status);
              }
              for await (const chunk of res.body) {
                arm();
                fs.writeSync(fd, chunk, 0, chunk.length, pos);
                pos += chunk.length;
                received += chunk.length;
                tick();
              }
              if (pos !== end) {
                throw new Error('short range');
              }
              break;
            } catch (err) {
              if (reason || attempt >= 2) {
                throw err;
              }
            }
          }
        };
        const parts = partsFor(total);
        const size = Math.ceil(total / parts);
        await Promise.all(Array.from({length: parts}, (_, i) => part(i * size, Math.min(total, (i + 1) * size))));
      } else {
        const go = () => fetch(url, {redirect: 'follow', signal: ac.signal});
        const res = await go().catch(err => (reason ? Promise.reject(err) : go()));
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        total = total || Number(res.headers.get('content-length')) || 0;
        for await (const chunk of res.body) {
          arm();
          fs.writeSync(fd, chunk);
          received += chunk.length;
          tick();
        }
      }
    } finally {
      fs.closeSync(fd);
    }
    const hash = crypto.createHash('sha256');
    await new Promise((ok, fail) => fs.createReadStream(dest).on('data', d => hash.update(d)).on('end', ok).on('error', fail));
    return hash.digest('hex');
  } catch (err) {
    throw reason ? new Error(reason) : err;
  } finally {
    clearTimeout(stall);
    fs.rmSync(progress, {force: true});
  }
}

function idOf(dir) {
  const pkg = JSON.parse(readOr(path.join(dir, 'package.json')) || '{}');
  return typeof pkg.name === 'string' ? `${pkg.publisher || 'brcode'}.${pkg.name}`.toLowerCase() : undefined;
}

function commit(extensionsDir, staging, dir) {
  const from = path.join(extensionsDir, staging);
  const id = idOf(from);
  if (!staging.startsWith('.staging-') || staging.includes('/') || !id) {
    throw new Error('no staged extension');
  }
  for (const entry of fs.readdirSync(extensionsDir)) {
    if (!entry.startsWith('.') && (entry === dir || safeId(path.join(extensionsDir, entry)) === id)) {
      fs.rmSync(path.join(extensionsDir, entry), {recursive: true, force: true});
    }
  }
  fs.renameSync(from, path.join(extensionsDir, dir));
}

function safeId(dir) {
  try {
    return idOf(dir);
  } catch {
    return undefined;
  }
}

function readOr(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

/** Writes extension/** under outDir. With `noNative`, ELF files are left out and listed. */
function unzip(buf, outDir, noNative) {
  const natives = [];
  const optional = new Set(); // every optionalDependencies name in any package.json
  let target;
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error('not a zip');
  }
  const root = path.resolve(outDir);
  fs.mkdirSync(root, {recursive: true});
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error('bad central directory');
    }
    const method = buf.readUInt16LE(p + 10);
    const comp = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    const meta = name === 'extension.vsixmanifest';
    if (!meta && (!name.startsWith('extension/') || name.endsWith('/'))) {
      continue; // [Content_Types].xml, directories
    }
    const rel = name.slice('extension/'.length);
    const dest = path.resolve(root, rel);
    if (!meta && (rel.split('/').includes('..') || !dest.startsWith(root + path.sep))) {
      throw new Error('path escape');
    }
    if (buf.readUInt32LE(local) !== 0x04034b50) {
      throw new Error('bad local header');
    }
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + comp);
    let body;
    if (method === 0) {
      body = data;
    } else if (method === 8) {
      body = zlib.inflateRawSync(data);
    } else {
      throw new Error('unsupported zip method');
    }
    if (meta) {
      target = /<Identity\b[^>]*\sTargetPlatform="([^"]*)"/.exec(body.toString('utf8'))?.[1];
    } else if (noNative && body.length >= 4 && body.readUInt32BE(0) === 0x7f454c46) {
      natives.push(rel);
      // No marker for a library: Python would take it before the .py of the same name.
      if (!/\.so(\.\d+)*$/.test(rel)) {
        fs.mkdirSync(path.dirname(dest), {recursive: true});
        fs.writeFileSync(dest, 'BRCODE_NATIVE_BLOCKED\n', {mode: 0o755}); // an extension may check before it starts it
      }
    } else {
      fs.mkdirSync(path.dirname(dest), {recursive: true});
      fs.writeFileSync(dest, body);
      if (noNative && path.basename(rel) === 'package.json') {
        try {
          Object.keys(JSON.parse(body.toString('utf8')).optionalDependencies || {}).forEach(dep => optional.add(dep));
        } catch {
          // not every file of that name is a manifest
        }
      }
    }
  }
  return {natives, target, optional};
}
