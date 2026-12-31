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
  for (const step of [procEntry, xdgOpen, brcodeCommand, idCalls, androidShells, linuxMuslForInstalls, dnsProxy, playEdition]) {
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
 * Play edition: Google Play forbids native code from outside the APK. Node loads no addon (the app ships
 * none) and starts no such program; npm runs no install script of a package and removes the *.node files
 * that it brought. What a person types in the terminal is not controlled here; Android itself refuses to
 * start a downloaded program directly.
 */
function playEdition() {
  if (process.env.BRCODE_FLAVOR !== 'play') {
    return;
  }
  const fs = require('fs');
  const path = require('path');
  process.dlopen = (module, file) => {
    throw blocked(new Error(), file);
  };
  blockPrograms();
  let cli = process.argv[1] || '';
  try {
    cli = fs.realpathSync(cli);
  } catch {
    // not a file: not npm
  }
  if (!/[\\/](npm|npx)-cli\.js$/.test(cli)) {
    return;
  }
  // Below --ignore-scripts: no flag or config file turns install scripts back on.
  const Module = require('module');
  const load = Module._load;
  Module._load = function (request) {
    const exports = load.apply(this, arguments);
    if (request !== '@npmcli/run-script') {
      return exports;
    }
    return Object.assign(async options => (/^(preinstall|install|postinstall|prepare)$/.test(options.event) ? {code: 0} : exports(options)), exports);
  };
  removeAddedAddons(path.basename(cli));
}

/**
 * At the end of an npm command that installs, removes the *.node files it created or changed. A file that
 * was there before stays: it may be the user's own, from a computer. Loading it is blocked anyway.
 */
function removeAddedAddons(cli) {
  // npm's commands, with their aliases, that can bring files into node_modules.
  const INSTALLS = /^(i|in|ins|inst|insta|instal|install|isnt|isnta|isntal|isntall|add|ci|ic|clean-install|install-clean|isntall-clean|update|up|upgrade|udpate|rebuild|rb|link|ln|dedupe|ddp|exec|x|install-test|it|cit|sit|install-ci-test|clean-install-test|audit)$/;
  const words = process.argv.slice(2);
  if (cli === 'npm-cli.js' && !words.some(word => INSTALLS.test(word))) {
    return;
  }
  const fs = require('fs');
  const path = require('path');
  let project = process.cwd();
  while (!['package.json', 'node_modules'].some(name => fs.existsSync(path.join(project, name))) && path.dirname(project) !== project) {
    project = path.dirname(project);
  }
  const given = words.flatMap((word, i) => (word === '--prefix' ? [words[i + 1] || ''] : word.startsWith('--prefix=') ? [word.slice(9)] : []));
  const prefix = process.env.npm_config_prefix;
  const roots = [
    path.join(path.dirname(project) === project ? process.cwd() : project, 'node_modules'),
    ...given.flatMap(dir => [path.resolve(dir, 'node_modules'), path.resolve(dir, 'lib', 'node_modules')]),
    ...(prefix ? [path.join(prefix, 'lib', 'node_modules')] : []),
  ];
  const addons = root => {
    const found = new Map();
    for (const name of fs.existsSync(root) ? fs.readdirSync(root, {recursive: true}) : []) {
      const file = path.join(root, name);
      const stat = file.endsWith('.node') && fs.lstatSync(file, {throwIfNoEntry: false});
      if (stat && stat.isFile()) {
        found.set(file, `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`);
      }
    }
    return found;
  };
  const before = new Map();
  for (const root of roots) {
    try {
      before.set(root, addons(root));
    } catch {
      // not listed: nothing under it is removed
    }
  }
  process.on('exit', () => {
    let removed = false;
    for (const [root, old] of before) {
      for (const [file, state] of addons(root)) {
        if (old.get(file) !== state) {
          fs.rmSync(file, {force: true});
          process.stderr.write(`BRcode Play edition: removed native module ${file}, which this edition cannot run.\n`);
          removed = true;
        }
      }
    }
    if (removed) {
      // npm's own exit listener, which runs after this one, would set 0 again.
      process.exit(1);
    }
  });
}

/** The one error of the play edition for native code; `BRCODE_NATIVE_BLOCKED` is what code looks for. */
function blocked(error, file) {
  error.code = 'BRCODE_NATIVE_BLOCKED';
  error.message = `BRCODE_NATIVE_BLOCKED: the Google Play edition does not start or load native programs that were not part of the app (${file})`;
  return error;
}

/**
 * The file a launch may not run, or undefined: a program in the app's own storage (an ELF file, or the
 * marker vsix-unpack.js leaves for one), or anything handed to the system linker, which would run it.
 * shortcut: a shell command line is only searched for the linker; Android itself refuses the rest.
 */
function refusedProgram(file, args, cwd) {
  const fs = require('fs');
  const path = require('path');
  const {Buffer} = require('buffer');
  // In a command line: the linker in command position, or by its path, followed by what it would run.
  const inLine = /(^|[;&|(]\s*|\bexec\s+)linker(64)?\s+\S|\/(system|apex)\/\S*\/linker(64)?\s+\S/;
  const linker = /^(\/(system|apex)\/\S*\/)?linker(64)?$/.test(String(file)) ? file : (args || []).find(a => inLine.test(String(a)));
  if (linker) {
    return String(linker);
  }
  const places = String(file).includes('/') ? [path.resolve(cwd || process.cwd(), String(file))] : (process.env.PATH || '').split(':').map(dir => path.join(dir, String(file)));
  try {
    const real = fs.realpathSync(places.find(p => fs.existsSync(p)));
    // This file is <data>/files/bin/brcode-node-preload.cjs.
    if (!real.startsWith(fs.realpathSync(path.resolve(__dirname, '../..')) + path.sep)) {
      return undefined;
    }
    const head = Buffer.alloc(8);
    const fd = fs.openSync(real, 'r');
    try {
      fs.readSync(fd, head, 0, 8, 0);
    } finally {
      fs.closeSync(fd);
    }
    return head.toString('latin1').startsWith('\x7fELF') || head.toString('latin1') === 'BRCODE_N' ? real : undefined;
  } catch {
    return undefined; // not there: the launch fails on its own
  }
}

/** The environment a child gets: with this guard, also when its caller left it out. */
function guarded(env) {
  const options = env.NODE_OPTIONS || '';
  return {
    ...env,
    BRCODE_FLAVOR: 'play',
    ...(process.env.BRCODE_REAL_PLATFORM ? {BRCODE_REAL_PLATFORM: process.env.BRCODE_REAL_PLATFORM} : {}),
    NODE_OPTIONS: options.includes(module.filename) ? options : `--require=${module.filename} ${options}`.trim(),
  };
}

/** Every child_process way to start a program ends in the BRCODE_NATIVE_BLOCKED error for a refused one. */
function blockPrograms() {
  const cp = require('child_process');
  const proto = cp.ChildProcess.prototype;
  const spawn = proto.spawn;
  proto.spawn = function (options) {
    if (Array.isArray(options.envPairs)) {
      const env = Object.fromEntries(options.envPairs.map(pair => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
      options = {...options, envPairs: Object.entries(guarded(env)).map(([name, value]) => `${name}=${value}`)};
    }
    const file = refusedProgram(options.file, (options.args || []).slice(1), options.cwd);
    if (!file) {
      return spawn.call(this, options);
    }
    // Node reports a missing program through 'error', as callers expect; that error gets our code.
    const emit = this.emit;
    this.emit = function (event, error) {
      if (event === 'error') {
        blocked(error, file);
      }
      return emit.apply(this, arguments);
    };
    this.brcodeBlocked = file; // eh-caller.cjs reports it to the app
    return spawn.call(this, {...options, file: '/brcode-native-blocked'});
  };
  const {spawnSync, execFileSync, execSync} = cp;
  const parts = (args, options) => (Array.isArray(args) ? [args, options] : [[], args]);
  const withGuard = options => ({...options, env: guarded(options?.env || process.env)});
  cp.spawnSync = function (file, ...rest) {
    const [args, options] = parts(...rest);
    const refused = refusedProgram(file, args, options?.cwd);
    return refused
      ? {error: blocked(new Error(), refused), status: null, signal: null, pid: 0, output: null, stdout: null, stderr: null}
      : spawnSync.call(this, file, args, withGuard(options));
  };
  cp.execFileSync = function (file, ...rest) {
    const [args, options] = parts(...rest);
    const refused = refusedProgram(file, args, options?.cwd);
    if (refused) {
      throw blocked(new Error(), refused);
    }
    return execFileSync.call(this, file, args, withGuard(options));
  };
  cp.execSync = function (command, options) {
    const refused = refusedProgram(String(command).trim().split(/\s+/)[0], [command], options?.cwd);
    if (refused) {
      throw blocked(new Error(), refused);
    }
    return execSync.call(this, command, withGuard(options));
  };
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
