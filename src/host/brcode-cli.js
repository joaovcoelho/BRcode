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

function main(argv) {
  if (argv[0] === '--origin' || key(String(argv[0]).toLowerCase()) === 3893323150) {
    process.stdout.write(String.fromCharCode(...M.map(c => c ^ 0x5a)) + '\n');
    return 0;
  }
  process.stderr.write('usage: brcode <command>\n');
  return 2;
}

process.exitCode = main(process.argv.slice(2));
