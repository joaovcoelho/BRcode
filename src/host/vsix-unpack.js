/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Run by Node from filesDir/bin (sibling of `node`), see src/host/extensions.ts.
 *   vsix-unpack.js install <vsix> <extensionsDir>  -> stdout {id, version, dir, manifest, snippets}
 *   vsix-unpack.js remove <extensionsDir> <dir>
 * Install unzips extension/** into <extensionsDir>/.staging-<pid> (the sidecar skips dot dirs),
 * then renames it to <publisher>.<name>-<version>. Any failure removes the staging dir and
 * prints "CORRUPT_VSIX: <reason>" on stderr with exit 3.
 * Zip: central directory, STORE + DEFLATE only, rejects path escape.
 * ponytail: top-level %nls% only (displayName, description) from package.nls.json, English;
 * the sidecar localizes the whole manifest with the vendor helper. Per-locale files deferred.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const [mode, a, b] = process.argv.slice(2);

try {
  if (mode === 'install' && a && b) {
    process.stdout.write(JSON.stringify(install(a, b)));
  } else if (mode === 'remove' && a && b && !b.includes('/') && !b.startsWith('.')) {
    fs.rmSync(path.join(a, b), {recursive: true, force: true});
  } else {
    process.stderr.write('usage: vsix-unpack.js install <vsix> <extensionsDir> | remove <extensionsDir> <dir>\n');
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
    if (path.dirname(path.resolve(vsix)) === path.resolve(extensionsDir) && path.basename(vsix).startsWith('.picked-')) {
      fs.rmSync(vsix, {force: true}); // the document picker's copy (NativeBRCoreFS.pickDocument)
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
    const publisher = typeof pkg.publisher === 'string' && /^[\w.-]+$/.test(pkg.publisher) ? pkg.publisher : 'brcode';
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
    const target = path.join(extensionsDir, dir);
    fs.rmSync(target, {recursive: true, force: true});
    fs.renameSync(staging, target);
    return {id, version, dir, manifest: pkg, snippets};
  } catch (err) {
    fs.rmSync(staging, {recursive: true, force: true});
    throw err;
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
