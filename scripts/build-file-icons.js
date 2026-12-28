/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Writes src/host/generated/fileIcons.json: VS Code's default file icons (Seti) and which file gets which,
// from extensions/theme-seti and the languages of VS Code's built-in extensions.
// usage: node scripts/build-file-icons.js [--check]   (--check only compares)

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const {Buffer} = require('buffer');

const ROOT = path.resolve(__dirname, '..');
const EXTENSIONS = path.join(ROOT, 'vendor', 'vscode', 'extensions');
const OUT = path.join(ROOT, 'src', 'host', 'generated', 'fileIcons.json');

const readJson = file => JSON.parse(fs.readFileSync(path.join(EXTENSIONS, file), 'utf8'));

/** Every built-in language with what it claims; as in VS Code, the last extension to claim a name wins. */
function languages() {
  return fs
    .readdirSync(EXTENSIONS)
    .sort()
    .filter(name => fs.existsSync(path.join(EXTENSIONS, name, 'package.json')))
    .flatMap(name => readJson(`${name}/package.json`).contributes?.languages ?? []);
}

function buildFileIcons(seti = readJson('theme-seti/icons/vs-seti-icon-theme.json')) {
  const {iconDefinitions, light} = seti;
  const icons = {};
  const keep = (id, lightId) => {
    const [dark, bright] = [iconDefinitions[id], iconDefinitions[lightId ?? id]];
    icons[id] = [parseInt(dark.fontCharacter.slice(1), 16), dark.fontColor, bright.fontColor];
    return id;
  };
  const table = kind => Object.fromEntries(Object.entries(seti[kind]).map(([name, id]) => [name.toLowerCase(), keep(id, light[kind][name])]));

  const byLanguage = table('languageIds');
  const claimed = {names: {}, exts: {}, patterns: {}};
  for (const {id, filenames = [], extensions = [], filenamePatterns = []} of languages()) {
    const icon = byLanguage[id.toLowerCase()];
    filenames.forEach(name => (claimed.names[name.toLowerCase()] = icon));
    extensions.forEach(ext => (claimed.exts[ext.replace(/^\./, '').toLowerCase()] = icon));
    // shortcut: a pattern with a folder in it needs the whole path; rows know only the name.
    filenamePatterns.filter(p => !p.includes('/')).forEach(p => (claimed.patterns[p.toLowerCase()] = icon));
  }
  return {
    icons,
    file: keep(seti.file, light.file),
    names: table('fileNames'),
    exts: table('fileExtensions'),
    // JSON drops a language without an icon: its files get the default one.
    languages: claimed,
  };
}

const serialize = built => `${JSON.stringify(built, null, 1)}\n`;

/** WOFF 1 is a TrueType font with each table deflated; Android loads only the TrueType form. */
function woffToTtf(woff) {
  const count = woff.readUInt16BE(12);
  const tables = Array.from({length: count}, (_, i) => {
    const at = 44 + i * 20;
    const [offset, packed, size] = [4, 8, 12].map(n => woff.readUInt32BE(at + n));
    const data = woff.subarray(offset, offset + packed);
    return {tag: woff.subarray(at, at + 4), sum: woff.subarray(at + 16, at + 20), data: packed < size ? zlib.inflateSync(data) : data};
  });
  const power = 2 ** Math.floor(Math.log2(count));
  const head = Buffer.alloc(12 + count * 16);
  woff.copy(head, 0, 4, 8);
  [count, power * 16, Math.log2(power), (count - power) * 16].forEach((n, i) => head.writeUInt16BE(n, 4 + i * 2));
  const parts = [head];
  let end = head.length;
  tables.forEach(({tag, sum, data}, i) => {
    const at = 12 + i * 16;
    tag.copy(head, at);
    sum.copy(head, at + 4);
    head.writeUInt32BE(end, at + 8);
    head.writeUInt32BE(data.length, at + 12);
    const padded = Buffer.concat([data, Buffer.alloc(-data.length & 3)]);
    parts.push(padded);
    end += padded.length;
  });
  return Buffer.concat(parts);
}

const setiFont = () => woffToTtf(fs.readFileSync(path.join(EXTENSIONS, 'theme-seti', 'icons', 'seti.woff')));

function main() {
  const text = serialize(buildFileIcons());
  if (process.argv.includes('--check')) {
    if (text !== fs.readFileSync(OUT, 'utf8')) {
      throw new Error('build-file-icons: src/host/generated/fileIcons.json is not what VS Code gives. Run node scripts/build-file-icons.js.');
    }
    return;
  }
  fs.writeFileSync(OUT, text);
  console.log(`wrote ${path.relative(ROOT, OUT)}`);
}

if (require.main === module) {
  main();
}

module.exports = {OUT, buildFileIcons, serialize, setiFont};
