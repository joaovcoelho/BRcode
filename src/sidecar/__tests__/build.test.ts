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
const NODE_PRELOAD = path.join(ROOT, 'src/host/brcode-node-preload.cjs');
const {assertNoNativeAddons, assertPackagesShipped, assertVendorPin, lazyPackages} = require('../../../scripts/build-eh.js');
const {EH_DEPS, runtimePackages} = require('../../../scripts/eh-deps.js');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));

function probe(preArgs: string[], code: string, esm = false): unknown {
  const args = [...preArgs, ...(esm ? ['--input-type=module'] : []), '-e', code];
  return JSON.parse(execFileSync(process.execPath, args, {encoding: 'utf8'}));
}

test('the build stops when the vendor checkout is not the pinned version', () => {
  const source = "export const VSCODE_VERSION = '1.2.3';";
  expect(() => assertVendorPin('1.2.3', source)).not.toThrow();
  expect(() => assertVendorPin('1.3.0', source)).toThrow('vendor/vscode is 1.3.0 but src/host/version.ts expects 1.2.3');
  expect(() => assertVendorPin('1.2.3', '')).toThrow('expects undefined');
});

test('the build names a package the host loads and the app does not ship', () => {
  expect(() => assertPackagesShipped(['node:fs', 'path', 'minimist', '@vscode/spdlog', 'kerberos', '@vscode/proxy-agent/out/x'])).not.toThrow();
  expect(() => assertPackagesShipped(['minimist', '@new/pkg/lib/a.js', 'left-pad'])).toThrow('does not ship: @new/pkg, left-pad.');
});

test('packages loaded by string are found, comments and relative paths are not', () => {
  const source = [
    "const a = await importAMDNodeModule<typeof import('x')>('@vscode/iconv-lite-umd', 'lib/i.js');",
    'const b = require("undici");',
    "const c = require('./local');",
    "// const d = require('commented');",
    " * `require('documented')`",
  ].join('\n');
  expect(lazyPackages(source)).toEqual(['@vscode/iconv-lite-umd', 'undici']);
});

test('NOTICE.txt names the pinned VS Code', () => {
  const pin = /VSCODE_VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'src/host/version.ts'), 'utf8'))?.[1];
  expect(fs.readFileSync(path.join(ROOT, 'NOTICE.txt'), 'utf8')).toContain(`Visual Studio Code ${pin} extension host`);
});

(HAVE_VENDOR ? test : test.skip)('every shipped package has the version the pinned VS Code locks', () => {
  const remote = path.join(ROOT, 'vendor/vscode/remote');
  const npmLock = path.join(remote, 'package-lock.json');
  const locked = new Set<string>(
    fs.existsSync(npmLock)
      ? Object.entries(JSON.parse(fs.readFileSync(npmLock, 'utf8')).packages as Record<string, {version?: string}>)
          .map(([key, p]) => `${key.split('node_modules/').pop()}@${p.version}`)
      : [...fs.readFileSync(path.join(remote, 'pnpm-lock.yaml'), 'utf8').matchAll(/^ {2}'?((?:@[^/\s]+\/)?[^@\s'(]+@[^:'(\s]+)/gm)].map(m => m[1]),
  );
  const {packages} = JSON.parse(fs.readFileSync(path.join(EH_DEPS, 'package-lock.json'), 'utf8'));
  const shipped = (runtimePackages() as string[]).map(key => `${key.split('node_modules/').pop()}@${packages[key].version}`);
  expect(shipped.length).toBeGreaterThan(7);
  expect(shipped.filter(p => !locked.has(p))).toEqual([]);
  const build = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor/vscode/build/package.json'), 'utf8'));
  expect(packages['node_modules/esbuild'].version).toBe({...build.dependencies, ...build.devDependencies}.esbuild);
});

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

  // Run time keeps android (packages ship android-arm64 bindings); installs see Linux musl.
  test('with the musl loader, install scripts see linux and musl, run time stays android, shells are Android ones', () => {
    const files = fs.mkdtempSync(path.join(os.tmpdir(), 'brf-'));
    for (const d of ['home', 'bin', 'node_modules/npm-install-checks']) {
      fs.mkdirSync(path.join(files, d), {recursive: true});
    }
    fs.writeFileSync(path.join(files, 'bin/brexec'), '', {mode: 0o755});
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
    // No musl loader (play, or x86_64): npm keeps Android's rules and libc probes see no musl.
    expect(run()).toEqual(['android', false, '/system/bin/sh', '/system/bin/sh', 'rejected', 'rejected']);
    fs.writeFileSync(path.join(files, 'bin/ld-musl-aarch64.so.1'), '', {mode: 0o755});
    fs.writeFileSync(path.join(files, 'bin/ld-musl-x86_64.so.1'), '', {mode: 0o755});
    // Run time: still android, libc probes see musl; npm accepts a Linux musl package (not a glibc one).
    expect(run()).toEqual(['android', true, '/system/bin/sh', '/system/bin/sh', 'ok', 'rejected']);
    // An install script: linux + musl, and shell: true stays Android's shell (Node would pick /bin/sh).
    expect(run('postinstall')).toEqual(['linux', true, '/system/bin/sh', '/system/bin/sh', 'ok', 'rejected']);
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
