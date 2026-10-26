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
 * no loader, so nothing changes there. exec() goes through execFile, so a bare program path is
 * routed. ponytail: `shell: true`, execSync and exec() with arguments are not routed.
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
      return [file, args, ...rest];
    }
    if (Array.isArray(args)) {
      return [brexec, [file, ...args], ...rest];
    }
    return [brexec, [file], ...(args == null ? rest : [args, ...rest])];
  };
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const orig = cp[name];
    const wrapped = function (file, args, ...rest) {
      return orig.apply(this, route(file, args, rest));
    };
    // util.promisify(execFile) resolves {stdout, stderr} through this hook, not the callback.
    const custom = orig[require('util').promisify.custom];
    if (custom) {
      wrapped[require('util').promisify.custom] = (file, args, ...rest) => custom(...route(file, args, rest));
    }
    cp[name] = wrapped;
  }
}
