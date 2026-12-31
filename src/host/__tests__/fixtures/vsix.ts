/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

/** A VSIX: every file of `dir` under extension/, deflated, plus the vsce manifest. */
export function buildVsix(dir: string, vsixManifest = '<x/>'): Buffer {
  const entries: Array<[string, Buffer]> = [['extension.vsixmanifest', Buffer.from(vsixManifest)]];
  const walk = (d: string, rel: string) =>
    fs.readdirSync(d, {withFileTypes: true}).forEach(e =>
      e.isDirectory()
        ? walk(path.join(d, e.name), `${rel}${e.name}/`)
        : entries.push([`extension/${rel}${e.name}`, fs.readFileSync(path.join(d, e.name))]),
    );
  walk(dir, '');
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [file, body] of entries) {
    const data = zlib.deflateRawSync(body);
    const nameBuf = Buffer.from(file);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(body.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cenBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cenBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cenBuf, eocd]);
}
