/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// KTD18 platform preload, loaded with `node --require` before any vendor module.
// Bionic is Linux for every path VS Code takes, but `android` matches none of
// isLinux/isMacintosh/isWindows. Copied into assets/eh by scripts/build-eh.js.
// No-op on desktop, so the desktop integration tests run the host natively.
// The POSIX id calls and the native-program loader routing come from src/host/brcode-node-preload.cjs,
// which NODE_OPTIONS loads into every Node child of the app, the extension host included.
'use strict';

if (process.platform === 'android') {
  const os = require('os');
  process.env.BRCODE_REAL_PLATFORM = 'android';
  Object.defineProperty(process, 'platform', {value: 'linux', enumerable: true});
  os.platform = () => 'linux';
  // ESM `import {platform} from 'os'` reads a snapshot of the builtin's exports.
  require('module').syncBuiltinESMExports();
}
