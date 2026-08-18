/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Node unzip for .vsix (zip). STORE + DEFLATE only. Rejects path escape.
 * ponytail: not vscode extensionManagementService; Host execFile of this script.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const vsix = process.argv[2];
const dest = process.argv[3];
if (!vsix || !dest) {
  process.stderr.write('usage: vsix-unpack.js <vsix> <dest>\n');
  process.exit(2);
}

try {
  unzip(vsix, dest);
} catch (err) {
  process.stderr.write((err && err.message) || String(err));
  process.exit(1);
}

function unzip(file, outDir) {
  const buf = fs.readFileSync(file);
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error('not a zip');
  }
  const root = path.resolve(outDir);
  fs.mkdirSync(root, {recursive: true});
  let i = 0;
  while (i + 30 <= buf.length) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      const method = buf.readUInt16LE(i + 8);
      const comp = buf.readUInt32LE(i + 18);
      const nameLen = buf.readUInt16LE(i + 26);
      const extraLen = buf.readUInt16LE(i + 28);
      const name = buf.slice(i + 30, i + 30 + nameLen).toString('utf8');
      const dataStart = i + 30 + nameLen + extraLen;
      const data = buf.slice(dataStart, dataStart + comp);
      i = dataStart + comp;
      if (!name || name.endsWith('/')) {
        continue;
      }
      if (name.includes('..') || path.isAbsolute(name)) {
        throw new Error('path escape');
      }
      const target = path.resolve(root, name);
      if (target !== root && !target.startsWith(root + path.sep)) {
        throw new Error('path escape');
      }
      fs.mkdirSync(path.dirname(target), {recursive: true});
      let body;
      if (method === 0) {
        body = data;
      } else if (method === 8) {
        body = zlib.inflateRawSync(data);
      } else {
        throw new Error('unsupported zip method');
      }
      fs.writeFileSync(target, body);
      continue;
    }
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && (buf[i + 2] === 0x01 || buf[i + 2] === 0x05)) {
      break;
    }
    i += 1;
  }
  const pkgPath = path.join(root, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    throw new Error('corrupt vsix');
  }
  process.stdout.write(fs.readFileSync(pkgPath, 'utf8'));
}
