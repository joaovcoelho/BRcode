/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Android fixes for every Node child of the app: the terminal, npm, the sidecar and the extension
// host. ExecSupport.nodeEnv adds `--require filesDir/bin/brcode-node-preload.cjs` to NODE_OPTIONS.
// Node keeps reporting `android` at run time: the JS ecosystem ships android-arm64 builds (rollup,
// esbuild, swc) that bionic Node loads. No-op off Android, so desktop tests run Node natively.
// A failure here must never stop a Node process, so every step is best effort.
'use strict';

if ((process.platform === 'android' || process.env.BRCODE_REAL_PLATFORM === 'android') && !process.__brcodeNodePreload) {
  process.__brcodeNodePreload = true;
  for (const step of [idCalls, routeNativeSpawns, linuxMuslForInstalls]) {
    try {
      step();
    } catch {
      // ponytail: a broken step only loses its own fix.
    }
  }
  // ESM `import {spawn} from 'child_process'` reads a snapshot of the builtin's exports.
  require('module').syncBuiltinESMExports();
}

/** Node for Android omits the POSIX id calls; programs compare them with stat uids (Codex's IPC check). */
function idCalls() {
  // ponytail: supplementary groups and the set* calls stay absent.
  if (typeof process.getuid !== 'function') {
    const user = require('os').userInfo();
    process.getuid = process.geteuid = () => user.uid;
    process.getgid = process.getegid = () => user.gid;
  }
}

function appFiles() {
  return process.env.HOME ? require('path').dirname(process.env.HOME) : '';
}

/** full flavor with the arm64 musl loader in filesDir/bin (scripts/build-musl.sh). */
function muslLoader() {
  const files = appFiles();
  const loader = files && require('path').join(files, 'bin', `ld-musl-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}.so.1`);
  return loader && require('fs').existsSync(loader) ? loader : '';
}

/**
 * Two spawn fixes, both decided per call:
 * - full flavor: Android execs only from nativeLibraryDir (W^X), so a native program in app storage
 *   (an extension's codex, an npm package's binary) is spawned through the BRcode loader,
 *   filesDir/bin/brexec, as the terminal's `brexec` does. exec() goes through execFile, so a bare
 *   program path is routed. ponytail: `shell: true`, execSync and exec() with arguments are not.
 * - where the platform reads linux (the extension host, install scripts), Node's `shell: true` would
 *   be /bin/sh; Android's shell is /system/bin/sh.
 */
function routeNativeSpawns() {
  const fs = require('fs');
  const path = require('path');
  const cp = require('child_process');
  const {Buffer} = require('buffer');
  const {promisify} = require('util');
  const files = appFiles();
  const brexec = files && path.join(files, 'bin', 'brexec');
  const root = brexec && fs.existsSync(brexec) ? fs.realpathSync(files) + path.sep : '';
  const fakedLinux = () => process.env.BRCODE_REAL_PLATFORM === 'android' && process.platform === 'linux';
  const isOptions = a => a && typeof a === 'object' && !Array.isArray(a);
  const androidShell = o => (fakedLinux() && isOptions(o) && (o.shell === true || o.shell === undefined) ? {...o, shell: '/system/bin/sh'} : o);
  const isAppElf = file => {
    if (!root || typeof file !== 'string' || !path.isAbsolute(file)) {
      return false;
    }
    try {
      const real = fs.realpathSync(file);
      // A FIFO or device would block the read below.
      if (!real.startsWith(root) || !fs.statSync(real).isFile()) {
        return false;
      }
      const head = Buffer.alloc(4);
      const fd = fs.openSync(real, 'r');
      try {
        fs.readSync(fd, head, 0, 4, 0);
      } finally {
        fs.closeSync(fd);
      }
      return head.toString('latin1') === '\x7fELF';
    } catch {
      return false;
    }
  };
  // (file, args?, ...rest) -> (brexec, [file, ...args], ...rest). The program keeps the path it was
  // called by: multi-call binaries read their argv[0] name; an argv0 option cannot pass brexec.
  const route = (file, args, rest) => {
    const shellFix = list => list.map(a => (isOptions(a) && a.shell === true ? androidShell(a) : a));
    if (!isAppElf(file)) {
      return shellFix([file, args, ...rest]);
    }
    const noArgv0 = list => list.map(a => (isOptions(a) && 'argv0' in a ? (({argv0, ...o}) => o)(a) : a));
    if (Array.isArray(args)) {
      return shellFix(noArgv0([brexec, [file, ...args], ...rest]));
    }
    return shellFix(noArgv0([brexec, [file], ...(args == null ? rest : [args, ...rest])]));
  };
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const orig = cp[name];
    const wrapped = function (file, args, ...rest) {
      return orig.apply(this, route(file, args, rest));
    };
    // util.promisify(execFile) resolves {stdout, stderr} through this hook, not the callback.
    const custom = orig[promisify.custom];
    if (custom) {
      wrapped[promisify.custom] = (file, args, ...rest) => custom(...route(file, args, rest));
    }
    cp[name] = wrapped;
  }
  // execSync calls the internal spawnSync, not cp.spawnSync, and always uses a shell.
  const execSync = cp.execSync;
  cp.execSync = function (command, options) {
    return execSync.call(this, command, fakedLinux() ? androidShell(options ?? {}) : options);
  };
}

/**
 * full flavor with the musl loader: native CLIs published only for Linux (Codex, Claude Code) can be
 * installed and run, through brexec and the musl loader.
 * - npm: a package that Android does not match but Linux musl does is accepted too. Packages with an
 *   android build still install it, so run-time Node keeps loading android bindings.
 * - install scripts (npm_lifecycle_event): Node reports linux and a musl libc, so a postinstall
 *   (Claude Code's install.cjs) picks the Linux musl binary.
 */
function linuxMuslForInstalls() {
  if (!muslLoader()) {
    return;
  }
  const Module = require('module');
  const load = Module._load;
  Module._load = function (request, parent, isMain) {
    const exports = load.apply(this, arguments);
    if (request === 'npm-install-checks' && exports && !exports.__brcodeLinuxMusl) {
      const checkPlatform = exports.checkPlatform;
      exports.checkPlatform = (target, force, environment = {}) => {
        try {
          return checkPlatform(target, force, environment);
        } catch (err) {
          if (err?.code !== 'EBADPLATFORM') {
            throw err;
          }
          return checkPlatform(target, force, {...environment, os: 'linux', libc: 'musl'});
        }
      };
      exports.__brcodeLinuxMusl = true;
    }
    return exports;
  };
  if (['preinstall', 'install', 'postinstall'].includes(process.env.npm_lifecycle_event)) {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    process.env.BRCODE_REAL_PLATFORM = 'android';
    Object.defineProperty(process, 'platform', {value: 'linux', enumerable: true});
    require('os').platform = () => 'linux';
    if (typeof process.report?.getReport === 'function') {
      const getReport = process.report.getReport.bind(process.report);
      process.report.getReport = (...args) => {
        const report = getReport(...args);
        report.sharedObjects = [...(report.sharedObjects ?? []), `/lib/ld-musl-${arch}.so.1`];
        return report;
      };
    }
  }
}
