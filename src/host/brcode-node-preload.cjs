/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Android fixes for every Node child of the app: the terminal, npm, the sidecar and the extension
// host. ExecSupport.nodeEnv adds `--require filesDir/bin/brcode-node-preload.cjs` to NODE_OPTIONS.
// No-op off Android, so desktop tests run Node natively. The extension host also loads
// scripts/eh-preload.cjs, which reports the platform as linux (BRCODE_REAL_PLATFORM keeps android).
'use strict';

if ((process.platform === 'android' || process.env.BRCODE_REAL_PLATFORM === 'android') && !process.__brcodeNodePreload) {
  process.__brcodeNodePreload = true;
  const os = require('os');
  // Node for Android omits the POSIX id calls; programs compare them with stat uids (Codex's IPC
  // directory check). Bionic's getpwuid answers os.userInfo() with the app's own uid and gid.
  // ponytail: supplementary groups and the set* calls stay absent.
  if (typeof process.getuid !== 'function') {
    const user = os.userInfo();
    process.getuid = process.geteuid = () => user.uid;
    process.getgid = process.getegid = () => user.gid;
  }
  routeNativeSpawns();
  // ESM `import {spawn} from 'child_process'` reads a snapshot of the builtin's exports.
  require('module').syncBuiltinESMExports();
}

/**
 * full flavor: Android execs only from nativeLibraryDir (W^X), so a native program in app storage
 * (an extension's codex, an npm package's binary) is spawned through the BRcode loader,
 * filesDir/bin/brexec, as the terminal's `brexec` does. HOME is filesDir/home (ExecSupport.gitEnv).
 * The play build has no loader, so nothing changes there. exec() goes through execFile, so a bare
 * program path is routed. ponytail: `shell: true`, execSync and exec() with arguments are not routed.
 */
function routeNativeSpawns() {
  const fs = require('fs');
  const path = require('path');
  const cp = require('child_process');
  const {Buffer} = require('buffer');
  const {promisify} = require('util');
  const files = process.env.HOME ? path.dirname(process.env.HOME) : '';
  const brexec = files && path.join(files, 'bin', 'brexec');
  if (!brexec || !fs.existsSync(brexec)) {
    return;
  }
  const root = fs.realpathSync(files) + path.sep;
  presentLinuxMusl(fs, path, files);
  // Node picks /bin/sh for `shell: true` once process.platform reads linux; Android's is /system/bin/sh.
  const androidShell = list => {
    if (process.env.BRCODE_REAL_PLATFORM !== 'android') {
      return list;
    }
    return list.map(a => (a && typeof a === 'object' && !Array.isArray(a) && a.shell === true ? {...a, shell: '/system/bin/sh'} : a));
  };
  const isAppElf = file => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) {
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
  // called by: multi-call binaries read their argv[0] name. args may be omitted, null or an array.
  const route = (file, args, rest) => {
    if (!isAppElf(file)) {
      return androidShell([file, args, ...rest]);
    }
    if (Array.isArray(args)) {
      return androidShell([brexec, [file, ...args], ...rest]);
    }
    return androidShell([brexec, [file], ...(args == null ? rest : [args, ...rest])]);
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
}

/**
 * full flavor with the musl loader (arm64): report Linux and a musl libc, so npm and package
 * installers (Claude Code's postinstall, Codex's launcher) pick the Linux musl builds, which brexec
 * hands to that loader. npm reads the libc from process.report (glibcVersionRuntime absent and an
 * ld-musl shared object). BRCODE_REAL_PLATFORM keeps the truth, as in scripts/eh-preload.cjs.
 */
function presentLinuxMusl(fs, path, files) {
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const loader = path.join(files, 'bin', `ld-musl-${arch}.so.1`);
  if (!fs.existsSync(loader)) {
    return;
  }
  const os = require('os');
  process.env.BRCODE_REAL_PLATFORM = 'android';
  Object.defineProperty(process, 'platform', {value: 'linux', enumerable: true});
  os.platform = () => 'linux';
  const getReport = process.report.getReport.bind(process.report);
  process.report.getReport = (...args) => {
    const report = getReport(...args);
    report.sharedObjects = [...(report.sharedObjects ?? []), `/lib/ld-musl-${arch}.so.1`];
    return report;
  };
}
