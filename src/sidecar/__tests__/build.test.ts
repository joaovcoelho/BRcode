/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const PRELOAD = path.join(ROOT, 'scripts/eh-preload.cjs');
const {assertNoNativeAddons} = require('../../../scripts/build-eh.js');

function probe(preArgs: string[], code: string, esm = false): unknown {
  const args = [...preArgs, ...(esm ? ['--input-type=module'] : []), '-e', code];
  return JSON.parse(execFileSync(process.execPath, args, {encoding: 'utf8'}));
}

describe('KTD18 platform preload', () => {
  let fake = '';
  beforeAll(() => {
    fake = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brp-')), 'fake-android.cjs');
    fs.writeFileSync(fake, "Object.defineProperty(process, 'platform', {value: 'android'});\n");
  });

  test('on android, process.platform and os.platform() read linux', () => {
    const out = probe(
      ['--require', fake, '--require', PRELOAD],
      "console.log(JSON.stringify([process.platform, require('os').platform(), process.env.BRCODE_REAL_PLATFORM]))",
    );
    expect(out).toEqual(['linux', 'linux', 'android']);
  });

  test('ESM named imports of os see linux too', () => {
    const out = probe(
      ['--require', fake, '--require', PRELOAD],
      "import {platform} from 'os'; console.log(JSON.stringify(platform()))",
      true,
    );
    expect(out).toBe('linux');
  });

  // Node for Android builds without process.getuid & co; extensions compare them to stat uids
  // (Codex: "IPC directory is not owned by the current user").
  test('on android, process.getuid and friends exist and match the user', () => {
    const noIds = fake.replace(/\.cjs$/, '-noids.cjs');
    fs.writeFileSync(noIds, fs.readFileSync(fake, 'utf8') + 'for (const f of ["getuid", "geteuid", "getgid", "getegid"]) delete process[f];\n');
    const out = probe(
      ['--require', noIds, '--require', PRELOAD],
      "const u = require('os').userInfo(); console.log(JSON.stringify([process.getuid() === u.uid, process.geteuid() === u.uid, process.getgid() === u.gid, process.getegid() === u.gid]))",
    );
    expect(out).toEqual([true, true, true, true]);
  });

  test('is a no-op on desktop', () => {
    const out = probe(['--require', PRELOAD], 'console.log(JSON.stringify([process.platform, process.env.BRCODE_REAL_PLATFORM ?? null]))');
    expect(out).toEqual([process.platform, null]);
  });
});

test('build-eh fails when a .node file is present', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brn-'));
  fs.mkdirSync(path.join(dir, 'node_modules/x/build'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'node_modules/x/build/x.node'), '');
  expect(() => assertNoNativeAddons(dir)).toThrow(/native addons left/);
  fs.rmSync(path.join(dir, 'node_modules/x/build/x.node'));
  expect(() => assertNoNativeAddons(dir)).not.toThrow();
});
