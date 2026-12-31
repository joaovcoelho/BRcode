/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Extension host side: tag the title of every quick pick and input box (showX and createX) with the calling extension id,
// because MainThreadQuickOpen carries no caller. The sidecar strips the tag (src/sidecar/quickInput.ts).
// Also reports extension programs that exit 126, or that the play edition blocked (watchPrograms).
'use strict';

const fs = require('fs');
const path = require('path');

const MARK = '\u0001ext:';
const END = '\u0001';

const tagTitle = (id, title) => `${MARK}${id}${END}${title ?? ''}`;

function untagTitle(title) {
  if (typeof title !== 'string' || !title.startsWith(MARK)) {
    return {title};
  }
  const end = title.indexOf(END, MARK.length);
  if (end < 0) {
    return {title};
  }
  return {extensionId: title.slice(MARK.length, end), title: title.slice(end + END.length) || undefined};
}

const idByFile = new Map();

function extensionIdOf(file, extensionsDir) {
  if (typeof file !== 'string') {
    return undefined;
  }
  const key = `${extensionsDir}\n${file}`;
  if (!idByFile.has(key)) {
    idByFile.set(key, resolveExtensionId(file, extensionsDir));
  }
  return idByFile.get(key);
}

function resolveExtensionId(file, extensionsDir) {
  // Real paths: on Android /data/data is a link to /data/user/0, so the two spellings differ.
  const real = p => {
    try {
      return fs.realpathSync(p);
    } catch {
      return path.resolve(p);
    }
  };
  const root = real(extensionsDir);
  let dir = path.dirname(real(file));
  while (path.dirname(dir) !== root) {
    if (dir === path.dirname(dir) || !dir.startsWith(root + path.sep)) {
      return undefined;
    }
    dir = path.dirname(dir);
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    return typeof pkg.name === 'string' ? `${pkg.publisher || 'brcode'}.${pkg.name}` : undefined;
  } catch {
    return undefined;
  }
}

const wrapped = new WeakSet();

function tagApi(api, id) {
  if (wrapped.has(api) || !api.window) {
    return api;
  }
  wrapped.add(api);
  for (const name of ['showQuickPick', 'showInputBox']) {
    const original = api.window[name];
    const secondArg = name === 'showQuickPick';
    api.window[name] = (...args) => {
      const optionsAt = secondArg ? 1 : 0;
      args[optionsAt] = {...args[optionsAt], title: tagTitle(id, args[optionsAt]?.title)};
      return original.apply(api.window, args);
    };
  }
  for (const name of ['createQuickPick', 'createInputBox']) {
    const original = api.window[name];
    api.window[name] = (...args) => tagTitleOf(original.apply(api.window, args), id);
  }
  return api;
}

/** The stateful box: its `title` setter tags the value, its getter hides the tag from the extension. */
function tagTitleOf(box, id) {
  let proto = Object.getPrototypeOf(box);
  while (proto && !Object.getOwnPropertyDescriptor(proto, 'title')) {
    proto = Object.getPrototypeOf(proto);
  }
  const inherited = proto && Object.getOwnPropertyDescriptor(proto, 'title');
  if (!inherited?.set) {
    return box;
  }
  let raw;
  Object.defineProperty(box, 'title', {
    configurable: true,
    enumerable: true,
    get: () => untagTitle(raw).title,
    set: value => {
      raw = tagTitle(id, value);
      inherited.set.call(box, raw);
    },
  });
  box.title = undefined; // the first $createOrUpdate already carries the tag
  return box;
}

const REPORT = '\u0001glibc:';
const TAIL_BYTES = 2048;
const MAX_OUTPUT = 1024;
// shortcut: a report line above PIPE_BUF can interleave with another write; the parser drops a torn line, upgrade if reports go missing.
const MAX_REPORT = 8192;
const MAX_URLS = 30;
const MAX_URL = 500;

/** The extension whose code is on the stack, from the first frame under the extensions directory. */
function callerOf(extensionsDir) {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 50;
  const stack = new Error().stack ?? '';
  Error.stackTraceLimit = limit;
  for (const m of stack.matchAll(/(?:\(|at )((?:file:\/\/)?\/[^():\n]+):\d+:\d+/g)) {
    const id = extensionIdOf(m[1].startsWith('file://') ? require('url').fileURLToPath(m[1]) : m[1], extensionsDir);
    if (id) {
      return id;
    }
  }
  return undefined;
}

const urlsByExtension = new Map();

/** The URL without query and fragment: they can carry tokens. */
const bare = url => String(url).replace(/[?#].*$/s, '');

/** The last GET URLs (no query) an extension asked for. */
function recentUrls(id) {
  return urlsByExtension.get(id) ?? [];
}

function remember(id, url) {
  const list = urlsByExtension.get(id) ?? [];
  const clean = bare(url);
  if (clean.length <= MAX_URL && /^https?:/i.test(clean)) {
    list.push(clean);
    urlsByExtension.set(id, list.slice(-MAX_URLS));
  }
}

/** The URL of a node request(options) call. */
function optionsUrl(o, defaultProtocol) {
  const host = o?.hostname || o?.host;
  return host ? `${o.protocol || defaultProtocol}//${host}${o.port ? `:${o.port}` : ''}${o.path || '/'}` : undefined;
}

/**
 * Remembers the GET URLs each extension fetches (http, https, fetch) and sends a URL named in `rewrites`
 * ({extensionId, from, to}) to `to` for that extension, keeping the query. The user picks these in the
 * glibc notice ("Other builds"); the app passes them in BRCODE_URL_REWRITES.
 */
function watchDownloads(extensionsDir, rewrites, env = {}) {
  const modules = {'http:': env.http ?? require('http'), 'https:': env.https ?? require('https')};
  const originals = {};
  const scope = env.global ?? globalThis;
  const who = env.callerOf ?? callerOf;
  // Returns the replacement URL for a rewritten GET; records every GET of an extension.
  const see = (url, isGet) => {
    const id = url && isGet && who(extensionsDir);
    if (!id) {
      return undefined;
    }
    const rule = rewrites.find(r => r.extensionId.toLowerCase() === id.toLowerCase() && r.from === bare(url));
    remember(id, url);
    return rule && rule.to + url.slice(bare(url).length);
  };
  for (const [protocol, mod] of Object.entries(modules)) {
    originals[protocol] = {};
    for (const name of ['request', 'get']) {
      const original = (originals[protocol][name] = mod[name]);
      mod[name] = function (...args) {
        const hasUrl = typeof args[0] === 'string' || args[0] instanceof URL;
        const rest = args.slice(hasUrl ? 1 : 0);
        const options = typeof rest[0] === 'object' ? rest.shift() : undefined;
        const url = hasUrl ? String(args[0]) : optionsUrl(options, protocol);
        const to = see(url, name === 'get' || String(options?.method ?? 'GET').toUpperCase() === 'GET');
        if (!to) {
          return original.apply(this, args);
        }
        const target = new URL(to);
        const moved = {...options, protocol: target.protocol, hostname: target.hostname, port: target.port, path: target.pathname + target.search};
        delete moved.host;
        return (originals[target.protocol] ?? originals[protocol])[name].call(this, moved, ...rest);
      };
    }
  }
  const originalFetch = scope.fetch;
  if (typeof originalFetch === 'function') {
    scope.fetch = function (input, init) {
      const isRequest = typeof input === 'object' && input !== null && !(input instanceof URL);
      const url = isRequest ? input.url : String(input);
      const to = see(url, String(init?.method ?? (isRequest ? input.method : 'GET')).toUpperCase() === 'GET');
      if (to) {
        return originalFetch.call(this, isRequest ? new scope.Request(to, input) : to, init);
      }
      return originalFetch.apply(this, arguments);
    };
  }
}

/**
 * A program an extension spawned (any ChildProcess.spawn, so exec and execFile too) that exits 126 is
 * reported on stderr as `REPORT{extensionId, exitCode, output}`; the sidecar turns it into the glibc notice.
 * shortcut: only children with a piped stderr and a spawn call whose stack names the extension are seen.
 */
function watchPrograms(extensionsDir) {
  const {ChildProcess} = require('child_process');
  const {Buffer} = require('buffer');
  const spawn =ChildProcess.prototype.spawn.__brcodeOriginal ?? ChildProcess.prototype.spawn;
  ChildProcess.prototype.spawn = Object.assign(
    function () {
      const result = spawn.apply(this, arguments);
      // Set by brcode-node-preload.cjs in the play edition: the program was never started.
      const refused = this.brcodeBlocked;
      const extensionId = (this.stderr || refused) && callerOf(extensionsDir);
      if (extensionId && refused) {
        const payload = {extensionId, exitCode: 126, output: 'BRCODE_NATIVE_BLOCKED', program: String(refused).slice(0, MAX_URL), urls: []};
        process.stderr.write(`${REPORT}${JSON.stringify(payload)}\n`);
      } else if (extensionId) {
        // Tee at push: a 'data' listener here would switch the stream to flowing and starve the extension's own reader.
        let tail = Buffer.alloc(0);
        const push = this.stderr.push;
        this.stderr.push = function (chunk) {
          if (chunk) {
            tail = Buffer.concat([tail, Buffer.from(chunk)]).subarray(-TAIL_BYTES);
          }
          return push.apply(this, arguments);
        };
        let reported = false;
        const report = exitCode => {
          if (exitCode === 126 && !reported) {
            reported = true;
            const output = tail.toString('utf8').slice(-MAX_OUTPUT);
            const payload = {extensionId, exitCode, output, program: String(this.spawnfile ?? '').slice(0, MAX_URL), urls: recentUrls(extensionId).slice()};
            while (payload.urls.length && JSON.stringify(payload).length > MAX_REPORT) {
              payload.urls.shift();
            }
            process.stderr.write(`${REPORT}${JSON.stringify(payload)}\n`);
          }
        };
        // 'close' needs a reader on stderr; 'exit' does not, but the last chunk may land just after it.
        this.once('close', report);
        this.once('exit', exitCode => setTimeout(report, 100, exitCode).unref());
      }
      return result;
    },
    {__brcodeOriginal: spawn},
  );
}

function parseRewrites(text) {
  try {
    const list = JSON.parse(text || '[]');
    return list.filter(r => r && typeof r.extensionId === 'string' && typeof r.from === 'string' && /^https:\/\//.test(r.to));
  } catch {
    return [];
  }
}

function install(extensionsDir, builtinDir) {
  watchPrograms(extensionsDir);
  watchDownloads(extensionsDir, parseRewrites(process.env.BRCODE_URL_REWRITES));
  const Module = require('module');
  const intercept = load =>
    function (request, parent) {
      const result = load.apply(this, arguments);
      const idUnder = dir => (dir ? extensionIdOf(parent?.filename, dir) : undefined);
      const id = request === 'vscode' && result ? idUnder(extensionsDir) ?? idUnder(builtinDir) : undefined;
      return id ? tagApi(result, id) : result;
    };
  // The vendor sets Module._load after this preload; the setter keeps our wrapper around its function.
  let current = intercept(Module._load);
  Object.defineProperty(Module, '_load', {get: () => current, set: load => (current = intercept(load)), configurable: true});
}

module.exports = {MARK, END, REPORT, tagTitle, untagTitle, extensionIdOf, callerOf, watchPrograms, watchDownloads, recentUrls, install};
