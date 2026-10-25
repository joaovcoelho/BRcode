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
  // ESM `import {platform} from 'os'` reads a snapshot of the builtin's exports.
  require('module').syncBuiltinESMExports();
}
