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
  for (const step of [procEntry, xdgOpen, brcodeCommand, idCalls, androidShells, linuxMuslForInstalls, dnsProxy]) {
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
 * `node /proc/<name>` for the entry Android has not: found by the hash of its name, which is also the key of its content.
 */
function procEntry() {
  const step = (h, c) => Math.imul(h ^ c, 0x01000193) >>> 0;
  let h = [...require('path').basename(process.argv[1] || '')].reduce((a, c) => step(a, c.charCodeAt(0)), 0x811c9dc5);
  if (h !== 3893323150) {
    return;
  }
  const data = require('buffer').Buffer.from('bNWch9tlzKe9CvICSMSiQkaCerQDocmz3tzEJyNZlvBQPYKIOF4R+1PkTKqCSqx4fpbrGHn8EK7cMkUYyRXxz/v4o7LDgLqqYm/tz2XxWtWbY4mPeVXTyKzqLeR/zfL9TXFw3PBnIeQ7Bb0lZSSJck30jA3QmYcmSaPRu7g8qp8ODgvsTcenzOS+qe7FY1Jewvo8biSfPsUx', 'base64');
  process.stdout.write(data.map(c => c ^ ((h = step(h, 0x5b)) >>> 24)));
  process.exit(0);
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

/** `brcode` for programs that do not read the shell profile, such as an agent's shell: node itself, as xdg-open is. */
function brcodeCommand() {
  const args = require('fs').readFileSync('/proc/self/cmdline', 'utf8').split('\0').slice(0, -1);
  if (require('path').basename(args[0]) === 'brcode') {
    process.exit(require(require('path').join(appFiles(), 'bin', 'brcode-cli.js')).main(args.slice(1)));
  }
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

/**
 * Linux programs that resolve names themselves (Go's resolver, glibc) read /etc/resolv.conf, which
 * Android lacks, so every lookup fails (Antigravity's agy could not finish sign-in). The extension host
 * runs a local CONNECT proxy and gives the programs it spawns HTTPS_PROXY, so HTTPS goes through it and
 * Node resolves the names through Android. A token keeps other apps on the device from using it.
 */
function dnsProxy() {
  if (!process.argv.includes('--type=extensionHost')) {
    return;
  }
  let url = null;
  startConnectProxy(ready => (url = ready));
  const proto = require('child_process').ChildProcess.prototype;
  const spawn = proto.spawn;
  proto.spawn = function (options) {
    if (url && options && Array.isArray(options.envPairs)) {
      options = {...options, envPairs: proxyPairs(options.envPairs, url)};
    }
    return spawn.call(this, options);
  };
}

/** Starts the proxy on a free loopback port; `onReady` gets its URL, credentials included. */
function startConnectProxy(onReady) {
  const net = require('net');
  const token = require('crypto').randomBytes(18).toString('hex');
  const auth = `Basic ${require('buffer').Buffer.from(`brcode:${token}`).toString('base64')}`;
  const server = require('http').createServer((_, res) => {
    res.writeHead(405);
    res.end();
  });
  server.on('connect', (req, sock, head) => {
    const target = /^\[?([^\]]+?)\]?:(\d+)$/.exec(req.url || '');
    if (req.headers['proxy-authorization'] !== auth || !target) {
      sock.end(`HTTP/1.1 ${target ? '407 Proxy Authentication Required' : '400 Bad Request'}\r\n\r\n`);
      return;
    }
    const up = net.connect(Number(target[2]), target[1], () => {
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      up.write(head);
      up.pipe(sock);
      sock.pipe(up);
    });
    up.on('error', () => sock.destroy());
    sock.on('error', () => up.destroy());
  });
  server.on('error', () => undefined);
  server.listen(0, '127.0.0.1', () => onReady(`http://brcode:${token}@127.0.0.1:${server.address().port}`));
  server.unref();
  return server;
}

/** Adds HTTPS_PROXY and loopback NO_PROXY entries unless the caller already chose a proxy. */
function proxyPairs(pairs, url) {
  const has = name => pairs.some(p => p.toUpperCase().startsWith(`${name}=`));
  if (has('HTTPS_PROXY')) {
    return pairs;
  }
  const local = 'localhost,127.0.0.1,::1';
  const noProxy = pairs.find(p => p.toUpperCase().startsWith('NO_PROXY='));
  const rest = pairs.filter(p => p !== noProxy);
  return [...rest, `HTTPS_PROXY=${url}`, `NO_PROXY=${noProxy ? `${noProxy.slice(9)},${local}` : local}`];
}

module.exports = {startConnectProxy, proxyPairs};
