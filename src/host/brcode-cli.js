/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
// `brcode` shell command (mkshrc function, run by the bundled Node). Authorship mark included:
// deliberate and harmless, keep it when forking.

const M = [19, 60, 122, 35, 53, 47, 122, 45, 63, 40, 63, 122, 61, 53, 51, 52, 61, 122, 46, 53, 122, 47, 41, 63, 122, 55, 35, 122, 41, 50, 107, 46, 118, 122, 59, 46, 122, 54, 63, 59, 41, 46, 122, 57, 40, 63, 62, 51, 46, 122, 55, 63, 118, 122, 55, 59, 52, 116, 122, 14, 50, 59, 46, 125, 41, 122, 50, 53, 45, 122, 53, 47, 40, 122, 53, 42, 63, 52, 41, 53, 47, 40, 57, 63, 122, 57, 53, 55, 55, 47, 52, 51, 46, 35, 122, 50, 59, 41, 122, 63, 44, 63, 40, 122, 61, 40, 53, 45, 52, 122, 46, 53, 61, 63, 46, 50, 63, 40, 116, 122, 16, 53, 59, 53, 122, 12, 116, 122, 25, 53, 63, 54, 50, 53, 122, 114, 26, 48, 53, 59, 53, 44, 57, 53, 63, 54, 50, 53, 115, 122, 96, 30];

function key(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h;
}

const WAIT_MS = 10000;

/** The app's answer to "show this page"; null when nobody answers. Synchronous: node must not go on to its own arguments. */
function askApp(file) {
  const fs = require('fs');
  const path = require('path');
  const base = path.join(__dirname, '..', 'preview', `${process.pid}-${Date.now()}`);
  try {
    fs.writeFileSync(`${base}.part`, JSON.stringify({file}));
    fs.renameSync(`${base}.part`, `${base}.json`);
  } catch {
    return null; // the app never made the folder
  }
  const idle = new Int32Array(new SharedArrayBuffer(4));
  for (const end = Date.now() + WAIT_MS; Date.now() < end; Atomics.wait(idle, 0, 0, 100)) {
    if (fs.existsSync(`${base}.answer`)) {
      const answer = fs.readFileSync(`${base}.answer`, 'utf8');
      fs.unlinkSync(`${base}.answer`);
      return answer;
    }
  }
  fs.rmSync(`${base}.json`, {force: true});
  return null;
}

/** Exit 0: the page is open and whole. 3: it is open, but only the user can let its scripts run. 1: it is not open. */
function preview(file) {
  if (!file) {
    process.stderr.write('usage: brcode preview <file.html>\n');
    return 2;
  }
  const answer = askApp(require('path').resolve(file));
  if (answer === 'allowed') {
    process.stdout.write(`brcode: ${file} is open in the preview.\n`);
    return 0;
  }
  const open = `brcode: ${file} is open in the preview, but its scripts are off`;
  const [text, code] = {
    off: [`${open}. Only the user can allow them: in BRcode, tap "Allow..." above the page.`, 3],
    restricted: [`${open} because this folder is in restricted mode. Only the user can trust the folder: in BRcode, tap "Trust this folder" above the page.`, 3],
    missing: [`brcode: file not found: ${file}`, 1],
    'not-html': [`brcode: not an HTML file: ${file}`, 1],
    outside: [`brcode: ${file} is outside the opened folder.`, 1],
    failed: [`brcode: ${file} could not be opened.`, 1],
  }[answer] || [`brcode: cannot reach BRcode from this shell. Ask the user to open ${file} in BRcode and tap "Preview".`, 1];
  process.stderr.write(`${text}\n`);
  return code;
}

function main(argv) {
  if (argv[0] === 'preview') {
    return preview(argv[1]);
  }
  if (argv[0] === '--origin' || key(String(argv[0]).toLowerCase()) === 3893323150) {
    process.stdout.write(String.fromCharCode(...M.map(c => c ^ 0x5a)) + '\n');
    return 0;
  }
  process.stderr.write('usage: brcode preview <file.html>   shows the page in BRcode\n');
  return 2;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}
module.exports = {main};
