/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Android fixes for every Node child of the app (NODE_OPTIONS --require, ExecSupport.nodeEnv).
// Node keeps reporting `android` at run time: rollup, esbuild and swc ship android-arm64 builds.
'use strict';

if ((process.platform === 'android' || process.env.BRCODE_REAL_PLATFORM === 'android') && !process.__brcodeNodePreload) {
  process.__brcodeNodePreload = true;
  for (const step of [xdgOpen, idCalls, androidShells, linuxMuslForInstalls]) {
    try {
      step();
    } catch {
      // A broken step must never stop a Node process.
    }
  }
  // ESM `import {spawn} from 'child_process'` reads a snapshot of the builtin's exports.
  require('module').syncBuiltinESMExports();
}

/**
 * `xdg-open` (and $BROWSER) is node itself, linked by ExecSupport.kt: scripts in app storage cannot be
 * exec'd, and a shell function is invisible to programs that spawn it. This runs before node reads its
 * script argument, so `xdg-open <url>` never loads a file. It asks the app to open the url by writing
 * the BRcode-private OSC 7777;open to the terminal (the app asks the user first). Without a tty the
 * url goes to stderr and the exit code is 1.
 */
function xdgOpen() {
  const fs = require('fs');
  // process.argv[1] is already resolved against the cwd by now; the raw command line is not.
  const args = fs.readFileSync('/proc/self/cmdline', 'utf8').split('\0');
  if (require('path').basename(args[0]) !== 'xdg-open') {
    return;
  }
  const url = args.slice(1).find(a => a && !a.startsWith('-'));
  if (!url) {
    process.stderr.write('usage: xdg-open <url>\n');
    process.exit(2);
  }
  try {
    if (/[\x00-\x1f\x7f]/.test(url)) {
      throw new Error('control character');
    }
    fs.writeSync(fs.openSync('/dev/tty', 'w'), `\x1b]7777;open;${url}\x07`);
  } catch {
    process.stderr.write(`${url}\n`);
    process.exit(1);
  }
  process.exit(0);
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

function muslLoader() {
  const files = appFiles();
  const loader = files && require('path').join(files, 'bin', `ld-musl-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}.so.1`);
  return loader && require('fs').existsSync(loader) ? loader : '';
}

/** Where platform is faked as linux, Node would pick /bin/sh, which Android lacks. */
function androidShells() {
  const cp = require('child_process');
  const promisifyCustom = require('util').promisify.custom;
  const fakedLinux = () => process.env.BRCODE_REAL_PLATFORM === 'android' && process.platform === 'linux';
  const isOptions = a => a && typeof a === 'object' && !Array.isArray(a);
  const fix = a => (fakedLinux() && isOptions(a) && a.shell === true ? {...a, shell: '/system/bin/sh'} : a);
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
    const orig = cp[name];
    const wrapped = function (...args) {
      return orig.apply(this, args.map(fix));
    };
    // util.promisify(execFile) resolves {stdout, stderr} through this hook, not the callback.
    const custom = orig[promisifyCustom];
    if (custom) {
      wrapped[promisifyCustom] = (...args) => custom(...args.map(fix));
    }
    cp[name] = wrapped;
  }
  // execSync calls the internal spawnSync, not cp.spawnSync, and always uses a shell.
  const execSync = cp.execSync;
  cp.execSync = function (command, options) {
    const o = options ?? {};
    return execSync.call(this, command, fakedLinux() && (o.shell === true || o.shell === undefined) ? {...o, shell: '/system/bin/sh'} : options);
  };
}

/**
 * npm accepts Linux musl packages when no android one matches, and install scripts see linux + musl,
 * so CLIs published only for Linux (Codex, Claude Code) install their musl build.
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
    process.env.BRCODE_REAL_PLATFORM = 'android';
    Object.defineProperty(process, 'platform', {value: 'linux', enumerable: true});
    require('os').platform = () => 'linux';
  }
  // libc probes (detect-libc, napi-postinstall) read this at run time too, not only in install scripts.
  if (typeof process.report?.getReport === 'function') {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    const getReport = process.report.getReport.bind(process.report);
    process.report.getReport = (...args) => {
      const report = getReport(...args);
      if (report.header) {
        delete report.header.glibcVersionRuntime;
      }
      report.sharedObjects = [...(report.sharedObjects ?? []), `/lib/ld-musl-${arch}.so.1`];
      return report;
    };
  }
}
