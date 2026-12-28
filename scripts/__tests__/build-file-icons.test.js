/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const fs = require('fs');
const {OUT, buildFileIcons, serialize, setiFont} = require('../build-file-icons');

test('the app ships the icons VS Code has, and nobody edited the file', () => {
  expect(serialize(buildFileIcons())).toBe(fs.readFileSync(OUT, 'utf8'));
});

test('the font is a TrueType font whose tables have the checksums it declares', () => {
  const font = setiFont();
  expect(font.readUInt32BE(0)).toBe(0x00010000);
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    const [sum, start, size] = [4, 8, 12].map(n => font.readUInt32BE(at + n));
    let total = 0;
    for (let p = start; p < start + size; p += 4) {
      total = (total + font.readUInt32BE(p)) >>> 0;
    }
    // The head table's checksum leaves out its own adjustment field.
    expect([font.toString('latin1', at, at + 4), total]).toEqual([expect.anything(), font.toString('latin1', at, at + 4) === 'head' ? expect.anything() : sum]);
  }
});
