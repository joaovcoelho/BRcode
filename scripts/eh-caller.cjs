/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Extension host side: tag the title of every quick pick and input box (showX and createX) with the calling extension id,
// because MainThreadQuickOpen carries no caller. The sidecar strips the tag (src/sidecar/quickInput.ts).
// Also reports extension programs that exit 126 (watchPrograms).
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
// Keeps the report line under PIPE_BUF so concurrent writes to stderr stay whole.
const MAX_OUTPUT = 1024;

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
      const extensionId = this.stderr && callerOf(extensionsDir);
      if (extensionId) {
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
            process.stderr.write(`${REPORT}${JSON.stringify({extensionId, exitCode, output})}\n`);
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

function install(extensionsDir) {
  watchPrograms(extensionsDir);
  const Module = require('module');
  const intercept = load =>
    function (request, parent) {
      const result = load.apply(this, arguments);
      const id = request === 'vscode' && result ? extensionIdOf(parent?.filename, extensionsDir) : undefined;
      return id ? tagApi(result, id) : result;
    };
  // The vendor sets Module._load after this preload; the setter keeps our wrapper around its function.
  let current = intercept(Module._load);
  Object.defineProperty(Module, '_load', {get: () => current, set: load => (current = intercept(load)), configurable: true});
}

module.exports = {MARK, END, REPORT, tagTitle, untagTitle, extensionIdOf, callerOf, watchPrograms, install};
