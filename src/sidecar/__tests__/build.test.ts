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
// The id calls and the loader routing live in the Node preload every app Node child loads.
const NODE_PRELOAD = path.join(ROOT, 'src/host/brcode-node-preload.cjs');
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

  // W^X: an extension's own native program (Codex's codex) cannot be exec'd from app storage, so the
  // full flavor hands it to the BRcode loader at filesDir/bin/brexec.
  test('on android with the loader, an app-storage ELF is spawned through brexec; others are not', () => {
    const files = fs.mkdtempSync(path.join(os.tmpdir(), 'brf-'));
    fs.mkdirSync(path.join(files, 'home'));
    fs.mkdirSync(path.join(files, 'bin'));
    fs.mkdirSync(path.join(files, 'ext'));
    const brexec = path.join(files, 'bin/brexec');
    fs.writeFileSync(brexec, '#!/bin/sh\necho "via $*"\n', {mode: 0o755});
    const elf = path.join(files, 'ext/tool');
    fs.writeFileSync(elf, Buffer.from('\x7fELF-not-really', 'latin1'), {mode: 0o755});
    const script = path.join(files, 'ext/tool.sh');
    fs.writeFileSync(script, '#!/bin/sh\necho direct\n', {mode: 0o755});
    const fifo = path.join(files, 'ext/pipe');
    execFileSync('mkfifo', [fifo]);
    const code = `const cp = require('child_process');
      const {promisify} = require('util');
      const a = cp.spawnSync(${JSON.stringify(elf)}, ['x'], {encoding: 'utf8'}).stdout.trim();
      const b = cp.execFileSync(${JSON.stringify(elf)}, {encoding: 'utf8'}).trim();
      const c = cp.spawnSync(${JSON.stringify(script)}, [], {encoding: 'utf8'}).stdout.trim();
      const d = cp.spawnSync(${JSON.stringify(elf)}, null, {encoding: 'utf8'}).stdout.trim();
      const e = cp.spawnSync(${JSON.stringify(fifo)}, [], {encoding: 'utf8'}).error ? 'fifo-not-routed' : 'fifo-ran';
      (async () => {
        const f = (await promisify(cp.execFile)(${JSON.stringify(elf)}, ['p'])).stdout.trim();
        const g = (await promisify(cp.execFile)(${JSON.stringify(script)}, [])).stdout.trim();
        cp.execFile(${JSON.stringify(elf)}, ['y'], (err, out) => console.log(JSON.stringify([a, b, c, d, e, f, g, err ? String(err) : out.trim()])));
      })();`;
    const out = JSON.parse(
      execFileSync(process.execPath, ['--require', fake, '--require', NODE_PRELOAD, '-e', code], {
        encoding: 'utf8',
        env: {...process.env, HOME: path.join(files, 'home')},
        timeout: 20000,
      }),
    );
    // The program keeps the path it was called by (multi-call binaries read their argv[0] name).
    expect(out).toEqual([`via ${elf} x`, `via ${elf}`, 'direct', `via ${elf}`, 'fifo-not-routed', `via ${elf} p`, 'direct', `via ${elf} y`]);
  });

  // npm and package installers (Claude Code's postinstall) pick Linux musl builds only when Node
  // reports linux and a musl libc; the full flavor runs those through the loader.
  // Run time keeps android (packages ship android-arm64 bindings); only installs see Linux musl, so
  // native CLIs published only for Linux (Claude Code, Codex) can be installed.
  test('with the musl loader, install scripts see linux and musl, run time stays android, shells are Android ones', () => {
    const files = fs.mkdtempSync(path.join(os.tmpdir(), 'brf-'));
    for (const d of ['home', 'bin', 'node_modules/npm-install-checks']) {
      fs.mkdirSync(path.join(files, d), {recursive: true});
    }
    fs.writeFileSync(path.join(files, 'bin/brexec'), '', {mode: 0o755});
    // A stand-in with npm-install-checks' contract: throw EBADPLATFORM unless os/libc match.
    fs.writeFileSync(
      path.join(files, 'node_modules/npm-install-checks/index.js'),
      `exports.checkPlatform = (t, force, env = {}) => {
        const os = env.os || process.platform, libc = env.libc || null;
        if ((t.os && !t.os.includes(os)) || (t.libc && !t.libc.includes(libc))) throw Object.assign(new Error('x'), {code: 'EBADPLATFORM'});
      };`,
    );
    const code = `const r = process.report.getReport();
      const cp = require('child_process');
      const s = cp.spawnSync('true', {shell: true});
      let x = 'ran';
      try { cp.execSync('true', {stdio: 'ignore'}); } catch (err) { x = err.path ?? err.code; }
      const checks = require('npm-install-checks');
      let musl, glibc;
      try { checks.checkPlatform({os: ['linux'], libc: ['musl']}); musl = 'ok'; } catch { musl = 'rejected'; }
      try { checks.checkPlatform({os: ['linux'], libc: ['glibc']}); glibc = 'ok'; } catch { glibc = 'rejected'; }
      console.log(JSON.stringify([process.platform, (r.sharedObjects || []).some(f => f.includes('ld-musl-')),
        s.error ? s.error.path : 'ran', x, musl, glibc]));`;
    const run = (lifecycle?: string) =>
      JSON.parse(
        execFileSync(process.execPath, ['--require', fake, '--require', NODE_PRELOAD, '-e', code], {
          encoding: 'utf8',
          cwd: files,
          env: {...process.env, HOME: path.join(files, 'home'), npm_lifecycle_event: lifecycle ?? ''},
        }),
      );
    // No musl loader (play, or x86_64): npm keeps Android's rules.
    expect(run()).toEqual(['android', false, '/system/bin/sh', '/system/bin/sh', 'rejected', 'rejected']);
    fs.writeFileSync(path.join(files, 'bin/ld-musl-aarch64.so.1'), '', {mode: 0o755});
    fs.writeFileSync(path.join(files, 'bin/ld-musl-x86_64.so.1'), '', {mode: 0o755});
    // Run time: still android; npm accepts a Linux musl package (not a glibc one).
    expect(run()).toEqual(['android', false, '/system/bin/sh', '/system/bin/sh', 'ok', 'rejected']);
    // An install script: linux + musl, and shell: true stays Android's shell (Node would pick /bin/sh).
    expect(run('postinstall')).toEqual(['linux', true, '/system/bin/sh', '/system/bin/sh', 'ok', 'rejected']);
  });

  test('ESM named imports of child_process see the loader routing', () => {
    const files = fs.mkdtempSync(path.join(os.tmpdir(), 'brf-'));
    for (const d of ['home', 'bin', 'ext']) {
      fs.mkdirSync(path.join(files, d));
    }
    fs.writeFileSync(path.join(files, 'bin/brexec'), '#!/bin/sh\necho "via $*"\n', {mode: 0o755});
    const elf = path.join(files, 'ext/tool');
    fs.writeFileSync(elf, Buffer.from('\x7fELF-not-really', 'latin1'), {mode: 0o755});
    const out = execFileSync(
      process.execPath,
      ['--require', fake, '--require', NODE_PRELOAD, '--input-type=module', '-e', `import {spawnSync} from 'child_process'; console.log(spawnSync(${JSON.stringify(elf)}, [], {encoding: 'utf8'}).stdout.trim())`],
      {encoding: 'utf8', env: {...process.env, HOME: path.join(files, 'home')}},
    ).trim();
    expect(out).toBe(`via ${elf}`);
  });

  // Node for Android builds without process.getuid & co; extensions compare them to stat uids
  // (Codex: "IPC directory is not owned by the current user").
  test('on android, process.getuid and friends exist and match the user', () => {
    const noIds = fake.replace(/\.cjs$/, '-noids.cjs');
    fs.writeFileSync(noIds, fs.readFileSync(fake, 'utf8') + 'for (const f of ["getuid", "geteuid", "getgid", "getegid"]) delete process[f];\n');
    const out = probe(
      ['--require', noIds, '--require', NODE_PRELOAD],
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
