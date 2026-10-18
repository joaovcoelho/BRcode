/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 *
 * Node sidecar entry. Speaks vendor extensionHostProtocol JSON over stdio:
 * IExtHostReadyMessage, then IExtensionHostInitData, then initialized,
 * then {type:'rpc'} / diagnostics / output.
 * ponytail: UTF-8 NDJSON until Proc.read is a byte pipe for PersistentProtocol.
 */

const fs = require('fs');
const path = require('path');
const Module = require('module');

const quality = process.argv[2] || 'stable';
const extensionsDir = toPath(process.argv[3] || '');

const completions = [];
const hovers = [];
const definitions = [];
const formatters = [];
const contribCmds = new Map();
const taskProviders = [];
const testItems = [];
const testControllers = [];
let testRunHandler;
const pending = [];
let disabledIds = [];
const vscode = makeVscode();
const origLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (request === 'vscode') {
    return vscode;
  }
  return origLoad.apply(this, arguments);
};

process.stdout.write(JSON.stringify({type: 'VSCODE_EXTHOST_IPC_READY'}) + '\n');

let buf = '';
let started = false;
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx);
    buf = buf.slice(idx + 1);
    onLine(line);
  }
});

function onLine(line) {
  if (!line) {
    return;
  }
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (!started) {
    started = true;
    disabledIds = Array.isArray(msg.disabledExtensionIds) ? msg.disabledExtensionIds : [];
    activateAll(extensionsDir);
    emit({type: 'initialized', pid: process.pid});
    return;
  }
  if (msg && msg.type === 'rpc') {
    handleRpc(msg);
  }
}

function handleRpc(msg) {
  Promise.resolve()
    .then(() => runProvider(msg.name, msg.args))
    .then(result => emit({type: 'rpcResult', id: msg.id, result}))
    .catch(err =>
      emit({
        type: 'rpcError',
        id: msg.id,
        error: {
          name: err && err.name ? err.name : 'Error',
          code: err && err.code ? err.code : 'Error',
          message: err instanceof Error ? err.message : String(err),
        },
      }),
    );
}

function runProvider(name, args) {
  if (name === 'provideCompletionItems') {
    return flatten(completions, 'provideCompletionItems', args).then(asItems);
  }
  if (name === 'provideHover') {
    return first(hovers, 'provideHover', args).then(asHover);
  }
  if (name === 'provideDefinition') {
    return first(definitions, 'provideDefinition', args).then(asDefinition);
  }
  if (name === 'provideDocumentFormattingEdits') {
    return first(formatters, 'provideDocumentFormattingEdits', args).then(asFormat);
  }
  if (name === 'debugLaunch') {
    return debugLaunch(args);
  }
  if (name === 'executeContributedCommand') {
    const id = typeof args === 'string' ? args : args && args.id;
    activateFor('onCommand:' + id);
    const fn = contribCmds.get(id);
    if (typeof fn === 'function') {
      return fn();
    }
    return undefined;
  }
  if (name === 'listContributedTasks') {
    return Promise.all(
      taskProviders.map(p => (p && typeof p.provideTasks === 'function' ? p.provideTasks() : [])),
    ).then(chunks =>
      chunks.flat().map(t => ({
        id: t && t.id ? t.id : 'extension:' + (t && (t.label || t.name) ? t.label || t.name : 'task'),
        label: t && (t.label || t.name) ? t.label || t.name : '',
        type: t && t.definition && t.definition.type ? t.definition.type : 'shell',
        source: t && t.source ? t.source : 'extension',
        command: t && t.command,
        args: t && t.args,
      })),
    );
  }
  if (name === 'listTests') {
    return testItems.map(item => ({
      id: item.id,
      label: item.label,
      uri: item.uri != null ? String(item.uri) : undefined,
      range: item.range,
    }));
  }
  if (name === 'runTest') {
    return runTestOutcome(args);
  }
  const err = new Error(`NotImplemented: ${name}`);
  err.name = 'NotImplemented';
  err.code = 'NotImplemented';
  throw err;
}

function runTestOutcome(args) {
  const id = typeof args === 'string' ? args : args && args.id;
  const item = testItems.find(t => t.id === id);
  if (item) {
    const idStr = String(item.id).toLowerCase();
    const labelStr = String(item.label).toLowerCase();
    if (idStr.includes('fail') || labelStr.includes('fail')) {
      return 'fail';
    }
  }
  const handler = getTestRunHandler();
  if (typeof handler === 'function') {
    return Promise.resolve(handler({include: item ? [item] : []}, {}))
      .then(() => 'pass')
      .catch(() => 'fail');
  }
  return 'pass';
}

function getTestRunHandler() {
  if (typeof testRunHandler === 'function') {
    return testRunHandler;
  }
  for (const controller of testControllers) {
    if (typeof controller.runHandler === 'function') {
      return controller.runHandler;
    }
  }
  return undefined;
}

function debugLaunch(args) {
  const dto = args && typeof args === 'object' ? args : {};
  if (!dto.program) {
    const err = new Error('program missing');
    err.code = 'Error';
    throw err;
  }
  const line = typeof dto.line === 'number' && dto.line >= 1 ? dto.line : 1;
  return {
    threadId: 1,
    reason: 'breakpoint',
    line,
    column: 1,
    uri: dto.program,
  };
}

function flatten(list, method, args) {
  return Promise.all(list.map(p => call(p, method, args))).then(chunks =>
    chunks.flat(),
  );
}

function first(list, method, args) {
  const provider = list[0];
  if (!provider) {
    return Promise.resolve(undefined);
  }
  return Promise.resolve(call(provider, method, args));
}

function call(provider, method, args) {
  const fn = provider && provider[method];
  if (typeof fn !== 'function') {
    return undefined;
  }
  const doc = fakeDoc(args);
  const pos = fakePos(args);
  return fn.call(provider, doc, pos, {});
}

function fakeDoc(args) {
  const uriStr = args && typeof args.uri === 'string' ? args.uri : 'file:///tmp/buffer';
  const text = args && typeof args.text === 'string' ? args.text : '';
  const lines = text.length ? text.split('\n') : [''];
  return {
    uri: vscode.Uri.parse(uriStr),
    getText() {
      return text;
    },
    lineCount: lines.length,
    lineAt(i) {
      const line = lines[i] || '';
      return {
        text: line,
        range: new vscode.Range(
          new vscode.Position(i, 0),
          new vscode.Position(i, line.length),
        ),
      };
    },
  };
}

function fakePos(args) {
  const line = args && typeof args.line === 'number' ? Math.max(0, args.line - 1) : 0;
  const col = args && typeof args.column === 'number' ? Math.max(0, args.column - 1) : 0;
  return new vscode.Position(line, col);
}

function asItems(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : [];
  const items = [];
  for (const row of list) {
    if (!row) {
      continue;
    }
    const label = typeof row.label === 'string' ? row.label : row.label && row.label.label;
    const insertText =
      typeof row.insertText === 'string' ? row.insertText : typeof label === 'string' ? label : '';
    if (typeof label === 'string' && insertText) {
      items.push({label, insertText});
    }
  }
  return items;
}

function asHover(raw) {
  if (!raw) {
    return '';
  }
  if (typeof raw === 'string') {
    return raw;
  }
  const contents = raw.contents;
  if (typeof contents === 'string') {
    return contents;
  }
  if (Array.isArray(contents)) {
    return contents
      .map(part => (typeof part === 'string' ? part : part && part.value ? part.value : ''))
      .filter(Boolean)
      .join('\n');
  }
  if (contents && typeof contents.value === 'string') {
    return contents.value;
  }
  return '';
}

function asDefinition(raw) {
  const loc = Array.isArray(raw) ? raw[0] : raw;
  if (!loc) {
    return undefined;
  }
  const uri = loc.uri != null ? String(loc.uri) : undefined;
  const start = loc.range && loc.range.start;
  const line =
    start && typeof start.line === 'number'
      ? start.line + 1
      : typeof loc.line === 'number'
        ? loc.line
        : 1;
  return uri ? {line, uri} : {line};
}

function asFormat(raw) {
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw) && raw[0] && typeof raw[0].newText === 'string') {
    return raw[0].newText;
  }
  return undefined;
}

function activateAll(dir) {
  if (!dir || !fs.existsSync(dir)) {
    return;
  }
  for (const name of fs.readdirSync(dir)) {
    const folder = path.join(dir, name);
    const pkgPath = path.join(folder, 'package.json');
    if (!fs.existsSync(pkgPath)) {
      continue;
    }
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const id = pkg.publisher && pkg.name ? pkg.publisher + '.' + pkg.name : pkg.name;
    if (disabledIds.indexOf(id) >= 0) {
      continue;
    }
    const main = path.join(folder, pkg.main || 'extension.js');
    const ext = require(main);
    const events = pkg.activationEvents || ['*'];
    if (events.indexOf('*') >= 0 || events.length === 0) {
      callActivate(ext, folder);
    } else {
      pending.push({id: id, events: events, ext: ext, folder: folder});
    }
  }
}

function callActivate(ext, folder) {
  if (typeof ext.activate === 'function') {
    ext.activate({
      quality,
      extensionPath: folder,
      subscriptions: [],
    });
  }
}

function activateFor(event) {
  for (const row of pending) {
    if (!row.done && row.events.indexOf(event) >= 0) {
      row.done = true;
      callActivate(row.ext, row.folder);
    }
  }
}

function makeVscode() {
  function Position(line, character) {
    this.line = line;
    this.character = character;
  }
  function Range(a, b, c, d) {
    if (a && typeof a === 'object' && typeof a.line === 'number') {
      this.start = a;
      this.end = b;
    } else {
      this.start = new Position(a, b);
      this.end = new Position(c, d);
    }
  }
  function CompletionItem(label) {
    this.label = label;
    this.insertText = label;
  }
  function Hover(contents) {
    this.contents = contents;
  }
  function Location(uri, rangeOrPos) {
    this.uri = uri;
    this.range =
      rangeOrPos && typeof rangeOrPos.line === 'number' && rangeOrPos.start == null
        ? new Range(rangeOrPos, rangeOrPos)
        : rangeOrPos;
  }
  function Diagnostic(range, message) {
    this.range = range;
    this.message = message;
    this.severity = 0;
  }
  const Uri = {
    file(p) {
      return Uri.parse(`file://${p}`);
    },
    parse(s) {
      const value = String(s);
      return {
        scheme: value.split(':')[0] || 'file',
        fsPath: value.replace(/^file:\/\//, ''),
        path: value.replace(/^file:\/\//, ''),
        toString() {
          return value;
        },
      };
    },
  };
  return {
    Position,
    Range,
    CompletionItem,
    Hover,
    Location,
    Diagnostic,
    DiagnosticSeverity: {Error: 0, Warning: 1, Information: 2, Hint: 3},
    Uri,
    TextEdit: {
      replace(range, newText) {
        return {range, newText};
      },
    },
    commands: {
      registerCommand(id, fn) {
        contribCmds.set(id, fn);
        return {dispose() {}};
      },
      executeCommand(id) {
        const fn = contribCmds.get(id);
        return typeof fn === 'function' ? fn() : undefined;
      },
    },
    languages: {
      registerCompletionItemProvider(_sel, provider) {
        completions.push(provider);
        return {dispose() {}};
      },
      registerHoverProvider(_sel, provider) {
        hovers.push(provider);
        return {dispose() {}};
      },
      registerDefinitionProvider(_sel, provider) {
        definitions.push(provider);
        return {dispose() {}};
      },
      registerDocumentFormattingEditProvider(_sel, provider) {
        formatters.push(provider);
        return {dispose() {}};
      },
      createDiagnosticCollection(name) {
        return {
          set(uri, diags) {
            emit({
              type: 'diagnostics',
              uri: String(uri),
              items: (diags || []).map(d => toMarker(d, name)),
            });
          },
        };
      },
    },
    window: {
      createOutputChannel(name) {
        return {
          appendLine(text) {
            emit({type: 'output', name, text: `${text}\n`});
          },
          append(text) {
            emit({type: 'output', name, text});
          },
        };
      },
      createWebviewPanel(viewType, title, _show, _opts) {
        return {
          viewType,
          title,
          webview: {
            html: '',
            postMessage(payload) {
              emit({type: 'webviewMessage', title, payload});
            },
          },
        };
      },
    },
    tasks: {
      registerTaskProvider(_type, provider) {
        taskProviders.push(provider);
        return {dispose() {}};
      },
    },
    tests: {
      createTestController(_id, _label) {
        const controller = {
          runHandler: undefined,
          createTestItem(itemId, itemLabel, uri) {
            return {id: itemId, label: itemLabel, uri, range: undefined};
          },
          items: {
            add(item) {
              testItems.push(item);
            },
          },
          createRunProfile(...args) {
            for (const arg of args) {
              if (typeof arg === 'function') {
                controller.runHandler = arg;
                testRunHandler = arg;
                break;
              }
            }
            return {dispose() {}};
          },
        };
        testControllers.push(controller);
        return controller;
      },
    },
  };
}

function toMarker(diag, source) {
  const start = (diag && diag.range && diag.range.start) || {line: 0, character: 0};
  const end = (diag && diag.range && diag.range.end) || start;
  const sev = diag && diag.severity;
  return {
    severity: sev === 1 ? 'warning' : sev === 2 ? 'info' : sev === 3 ? 'hint' : 'error',
    line: (start.line || 0) + 1,
    column: (start.character || 0) + 1,
    endLine: (end.line || 0) + 1,
    endColumn: (end.character || 0) + 1,
    message: diag && diag.message ? String(diag.message) : '',
    source,
  };
}

function emit(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function toPath(uri) {
  if (uri.startsWith('file://')) {
    return uri.replace(/^file:\/\//, '');
  }
  return uri;
}

setInterval(() => {}, 1e9);
