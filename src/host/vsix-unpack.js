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
 * Install only stages: it unzips extension/** into <extensionsDir>/.staging-<pid> (the sidecar
 * skips dot dirs). Commit, run after the user confirms, removes every installed dir of the same
 * id (older versions included) and renames staging to <publisher>.<name>-<version>; cancel is
 * `remove` of the staging dir. Download (U8b) writes the registry VSIX next to the extensions and
 * prints its sha256; the caller compares it with the published one before `install` (which deletes
 * it like a picked copy). A failed download prints "NETWORK: <reason>" on stderr with exit 4.
 * Any other failure removes the staging dir and prints
 * "CORRUPT_VSIX: <reason>" on stderr with exit 3.
 * Zip: central directory, STORE + DEFLATE only, rejects path escape.
 * ponytail: top-level %nls% only (displayName, description) from package.nls.json, English;
 * the sidecar localizes the whole manifest with the vendor helper. Per-locale files deferred.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Agent extensions bundle their CLI (openai.chatgpt is ~230 MB), so the VSIX streams to disk.
// A dead connection fails after STALL_MS with no data; a live but slow one gets LIMIT_MS in total.
const STALL_MS = Number(process.env.BRCODE_DL_STALL_MS) || 20000;
const LIMIT_MS = Number(process.env.BRCODE_DL_LIMIT_MS) || 180000;
const mb = n => (n / 1048576).toFixed(1);

const [mode, a, b, c] = process.argv.slice(2);

try {
  if (mode === 'install' && a && b) {
    process.stdout.write(JSON.stringify(install(a, b)));
  } else if (mode === 'commit' && a && b && c && safeName(c, false)) {
    commit(a, b, c);
  } else if (mode === 'remove' && a && b && safeName(b, true)) {
    fs.rmSync(path.join(a, b), {recursive: true, force: true});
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
    process.stderr.write('usage: vsix-unpack.js install <vsix> <extensionsDir> | commit <extensionsDir> <staging> <dir> | remove <extensionsDir> <dir> | download <url> <extensionsDir> <.download-name>\n');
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
    unzip(buf, staging);
    const pkgText = readOr(path.join(staging, 'package.json'));
    if (pkgText === undefined) {
      throw new Error('no extension/package.json');
    }
    const pkg = JSON.parse(pkgText);
    if (typeof pkg.name !== 'string' || !/^[\w.-]+$/.test(pkg.name)) {
      throw new Error('package.json has no valid name');
    }
    if (pkg.publisher !== undefined && !(typeof pkg.publisher === 'string' && /^[\w.-]+$/.test(pkg.publisher))) {
      throw new Error('package.json has an invalid publisher');
    }
    const publisher = pkg.publisher || 'brcode';
    const version = typeof pkg.version === 'string' && /^[\w.+-]+$/.test(pkg.version) ? pkg.version : '0.0.0';
    const id = `${publisher}.${pkg.name}`;
    const nls = JSON.parse(readOr(path.join(staging, 'package.nls.json')) || '{}');
    for (const key of ['displayName', 'description']) {
      const m = typeof pkg[key] === 'string' && /^%(.+)%$/.exec(pkg[key]);
      const msg = m && nls[m[1]];
      if (m) {
        pkg[key] = typeof msg === 'string' ? msg : (msg && msg.message) || pkg[key];
      }
    }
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
    return {id, version, dir, staging: path.basename(staging), manifest: pkg, snippets};
  } catch (err) {
    fs.rmSync(staging, {recursive: true, force: true});
    throw err;
  }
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
  let reason = '';
  let received = 0;
  let total = 0;
  const stop = why => {
    reason = why;
    ac.abort();
  };
  const limit = setTimeout(() => {
    const got = total ? `${mb(received)} of ${mb(total)} MB` : `${mb(received)} MB`;
    stop(`the connection is too slow (${got} in ${LIMIT_MS / 60000} minutes). Try again on a faster connection.`);
  }, LIMIT_MS);
  let stall;
  const arm = () => {
    clearTimeout(stall);
    stall = setTimeout(() => stop(`no data arrived for ${STALL_MS / 1000} s. Check the connection and try again.`), STALL_MS);
  };
  arm();
  try {
    const go = () => fetch(url, {redirect: 'follow', signal: ac.signal});
    const res = await go().catch(err => (reason ? Promise.reject(err) : go()));
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    total = Number(res.headers.get('content-length')) || 0;
    const hash = crypto.createHash('sha256');
    const fd = fs.openSync(dest, 'w');
    let shown = 0;
    try {
      for await (const chunk of res.body) {
        arm();
        fs.writeSync(fd, chunk);
        hash.update(chunk);
        received += chunk.length;
        if (Date.now() - shown > 500) {
          shown = Date.now();
          fs.writeFileSync(progress, `${received} ${total}`);
        }
      }
    } finally {
      fs.closeSync(fd);
    }
    return hash.digest('hex');
  } catch (err) {
    throw reason ? new Error(reason) : err;
  } finally {
    clearTimeout(limit);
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

function unzip(buf, outDir) {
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
    if (!name.startsWith('extension/') || name.endsWith('/')) {
      continue; // [Content_Types].xml, extension.vsixmanifest, directories
    }
    const rel = name.slice('extension/'.length);
    const target = path.resolve(root, rel);
    if (rel.split('/').includes('..') || !target.startsWith(root + path.sep)) {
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
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, body);
  }
}
