/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// KTD18 platform preload, loaded with `node --require` before any vendor module.
// Bionic is Linux for every path VS Code takes, but `android` matches none of
// isLinux/isMacintosh/isWindows. Copied into assets/eh by scripts/build-eh.js.
// No-op on desktop, so the desktop integration tests run the host natively.
'use strict';

if (process.platform === 'android') {
  const os = require('os');
  process.env.BRCODE_REAL_PLATFORM = 'android';
  Object.defineProperty(process, 'platform', {value: 'linux', enumerable: true});
  os.platform = () => 'linux';
  // Node for Android omits the POSIX id calls; extensions compare them with stat uids (Codex's IPC
  // directory check). Bionic's getpwuid answers os.userInfo() with the app's own uid and gid.
  // ponytail: supplementary groups and the set* calls stay absent.
  if (typeof process.getuid !== 'function') {
    const user = os.userInfo();
    process.getuid = process.geteuid = () => user.uid;
    process.getgid = process.getegid = () => user.gid;
  }
  routeNativeSpawns();
  // ESM `import {platform} from 'os'` reads a snapshot of the builtin's exports.
  require('module').syncBuiltinESMExports();
}

/**
 * full flavor: Android execs only from nativeLibraryDir (W^X), so a native program an extension
 * ships in app storage (Codex's codex) is spawned through the BRcode loader, filesDir/bin/brexec,
 * as the terminal's `brexec` does. HOME is filesDir/home (ExecSupport.gitEnv). The play build has
 * no loader, so nothing changes there. ponytail: `shell: true` and exec() strings are not routed.
 */
function routeNativeSpawns() {
  const fs = require('fs');
  const path = require('path');
  const cp = require('child_process');
  const {Buffer} = require('buffer');
  const files = process.env.HOME ? path.dirname(process.env.HOME) : '';
  const brexec = files && path.join(files, 'bin', 'brexec');
  if (!brexec || !fs.existsSync(brexec)) {
    return;
  }
  const root = fs.realpathSync(files) + path.sep;
  const appElf = file => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) {
      return undefined;
    }
    try {
      const real = fs.realpathSync(file);
      if (!real.startsWith(root)) {
        return undefined;
      }
      const head = Buffer.alloc(4);
      const fd = fs.openSync(real, 'r');
      try {
        fs.readSync(fd, head, 0, 4, 0);
      } finally {
        fs.closeSync(fd);
      }
      return head.toString('latin1') === '\x7fELF' ? real : undefined;
    } catch {
      return undefined;
    }
  };
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const orig = cp[name];
    cp[name] = function (file, args, ...rest) {
      const real = appElf(file);
      if (!real) {
        return orig.call(this, file, args, ...rest);
      }
      return Array.isArray(args)
        ? orig.call(this, brexec, [real, ...args], ...rest)
        : orig.call(this, brexec, [real], ...(args === undefined ? rest : [args, ...rest]));
    };
  }
}
