/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** @jest-environment node */
// check-play-clean.sh on small made-up AABs (needs python3 and unzip; an AAB needs no aapt2).
const {Buffer} = require('buffer');
const {execFileSync, spawnSync} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SCRIPT = path.join(__dirname, '../check-play-clean.sh');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brplay-'));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

/** A 64-bit ELF header with one PT_LOAD of this alignment. */
function elf(align) {
  const b = Buffer.alloc(120);
  b.write('\x7fELF\x02\x01', 'latin1');
  b.writeBigUInt64LE(64n, 32);
  b.writeUInt16LE(56, 54);
  b.writeUInt16LE(1, 56);
  b.writeUInt32LE(1, 64);
  b.writeBigUInt64LE(BigInt(align), 112);
  return b;
}

/** The check on an AAB of these files; `nested` become one zip under base/assets. */
function check(files, nested = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'a-'));
  const write = (root, entries) => {
    for (const [name, body] of Object.entries(entries)) {
      fs.mkdirSync(path.dirname(path.join(root, name)), {recursive: true});
      fs.writeFileSync(path.join(root, name), body);
    }
  };
  write(path.join(dir, 'aab'), {'BundleConfig.pb': 'x', 'base/manifest/AndroidManifest.xml': 'android.permission.INTERNET', ...files});
  write(path.join(dir, 'zip'), nested);
  const zip = (from, to) =>
    execFileSync('python3', ['-c', 'import shutil,sys\nshutil.move(shutil.make_archive(sys.argv[2], "zip", sys.argv[1]), sys.argv[2])', from, to]);
  if (Object.keys(nested).length) {
    fs.mkdirSync(path.join(dir, 'aab/base/assets'), {recursive: true});
    zip(path.join(dir, 'zip'), path.join(dir, 'aab/base/assets/n.zip'));
  }
  zip(path.join(dir, 'aab'), path.join(dir, 'p.aab'));
  return spawnSync('bash', [SCRIPT, path.join(dir, 'p.aab')], {encoding: 'utf8'});
}

test('an arm64 bundle aligned for 16 KB pages is clean', () => {
  const res = check({'base/lib/arm64-v8a/libx.so': elf(16384)});
  expect(res.stdout).toBe('play AAB is clean\n');
  expect(res.status).toBe(0);
});

test.each([
  [{'base/lib/arm64-v8a/libx.so': elf(4096)}, 'aligned to 4096'],
  [{'base/lib/arm64-v8a/libbrexec-preload.so': elf(16384)}, 'holds base/lib/arm64-v8a/libbrexec-preload.so'],
  [{'base/lib/x86_64/libx.so': elf(16384)}, 'arm64 only'],
  [{'base/assets/glibc-unpack.js': ''}, 'glibc-unpack'],
  [{'base/assets/index.android.bundle': 'https://deb.debian.org/debian/'}, 'deb.debian.org'],
  [{'base/dex/classes.dex': 'UpdateInstaller'}, 'update installer'],
  [{'base/manifest/AndroidManifest.xml': 'android.permission.REQUEST_INSTALL_PACKAGES'}, 'REQUEST_INSTALL_PACKAGES'],
])('rejects %#', (files, problem) => {
  const res = check(files);
  expect(res.stdout).toContain(problem);
  expect(res.status).toBe(1);
});

test('looks inside asset zips', () => {
  expect(check({}, {'lib/a.so': elf(4096)}).stdout).toContain('n.zip!lib/a.so is aligned to 4096');
});
