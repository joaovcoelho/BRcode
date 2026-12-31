const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'node_modules', 'monaco-editor', 'min', 'vs');
const dest = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'monaco', 'vs');
// KTD13: RN Android loads assets/fonts/<name>.ttf as fontFamily '<name>'.
const codiconSrc = path.join(__dirname, '..', 'node_modules', 'monaco-editor', 'esm', 'vs', 'base', 'browser', 'ui', 'codicons', 'codicon', 'codicon.ttf');
const codiconDest = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'fonts', 'codicon.ttf');

function copyDir(from, to) {
  fs.mkdirSync(to, {recursive: true});
  for (const entry of fs.readdirSync(from, {withFileTypes: true})) {
    const nextFrom = path.join(from, entry.name);
    const nextTo = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDir(nextFrom, nextTo);
    } else {
      fs.copyFileSync(nextFrom, nextTo);
    }
  }
}

// Extra-keys bar. Runs in the page (inlined below via toString) and in Jest.
// Named keys run Monaco commands; one character is typed so auto-closing brackets apply. A chord, or a
// named key without a command, reaches Monaco's keybindings as a synthetic keydown on `target`.
// Anything else is ignored so new key names stay forward compatible (C-EDITOR).
// ponytail: Esc closes every transient widget at once, not just the topmost as desktop does.
// A synthetic Ctrl+C/X/V keydown cannot use the clipboard: the host sends those as clipboard messages.
function applyKey(editor, key, mods, target, isText) {
  /* global KeyboardEvent */
  var commands = {
    Tab: ['tab'],
    Escape: ['hideSuggestWidget', 'closeParameterHints', 'closeFindWidget', 'removeSecondaryCursors', 'cancelSelection'],
    ArrowLeft: ['cursorLeft'],
    ArrowRight: ['cursorRight'],
    ArrowUp: ['cursorUp'],
    ArrowDown: ['cursorDown'],
    Home: ['cursorHome'],
    End: ['cursorEnd'],
    PageUp: ['cursorPageUp'],
    PageDown: ['cursorPageDown'],
    Delete: ['deleteRight']
  };
  var codes = {
    Backspace: 8, Tab: 9, Enter: 13, Escape: 27, PageUp: 33, PageDown: 34, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38,
    ArrowRight: 39, ArrowDown: 40, Insert: 45, Delete: 46, ';': 186, '=': 187, ',': 188, '-': 189, '.': 190,
    '/': 191, '`': 192, '[': 219, '\\': 220, ']': 221, "'": 222
  };
  for (var f = 1; f <= 12; f++) { codes['F' + f] = 111 + f; }
  if (typeof key !== 'string' || !key) { return false; }
  var held = Array.isArray(mods) ? mods : [];
  var has = function (map) { return Object.prototype.hasOwnProperty.call(map, key); };
  var shift = held.indexOf('shift') >= 0;
  if (held.indexOf('ctrl') < 0 && held.indexOf('alt') < 0) {
    if (isText || key.length === 1) {
      editor.trigger('keyboard', 'type', { text: shift ? key.toUpperCase() : key });
      return true;
    }
    if (!shift && has(commands)) {
      commands[key].forEach(function (id) { editor.trigger('keyboard', id, null); });
      return true;
    }
  }
  var code = /^[a-z0-9]$/i.test(key) ? key.toUpperCase().charCodeAt(0) : has(codes) ? codes[key] : 0;
  if (!code || !target) { return false; }
  target.dispatchEvent(new KeyboardEvent('keydown', {
    key: key, keyCode: code, which: code, bubbles: true, cancelable: true,
    ctrlKey: held.indexOf('ctrl') >= 0, altKey: held.indexOf('alt') >= 0, shiftKey: shift
  }));
  return true;
}

// Save acknowledgement (#1). Runs in the page (inlined below) and in Jest. The host echoes the
// {uri, versionId} the page sent with the save text; anything typed since, or a tab switch, keeps dirty.
function saveAcked(msg, uri, version) {
  return msg.ok === true && (msg.uri || null) === uri && msg.versionId === version;
}

// R3: in double-tap mode a hidden keyboard opens on the second tap on the text; one tap only places the caret.
// 'raise' is the tap-opens behaviour, also kept while the keyboard is up.
function tapAction(openOn, keyboardOff, tapCount, onText) {
  if (openOn !== 'doubleTap') { return 'raise'; }
  if (!keyboardOff) { return tapCount === 2 && onText ? 'close' : 'raise'; }
  return tapCount === 2 && onText ? 'open' : 'place';
}

// Focus the app did not get from a tap (load, restore, action, goto) must not raise the keyboard (R1).
// A textarea that already has the focus keeps its state, so a visible keyboard stays.
function focusQuietly(editor, input, active) {
  if (input !== active) { input.inputMode = 'none'; }
  editor.focus();
}

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"/>
<style>
html,body,#eds,#ed,#ed1,#diff{height:100%;margin:0;background:var(--vscode-editor-background);overflow:hidden}
#eds{display:flex}
#ed,#ed1{flex:1 1 0;min-width:0}
#ed1,#gap{display:none}
#gap{flex:0 0 44px;background:var(--vscode-editor-background)}
#ed,#ed1{position:relative}
.brcode-handle{position:absolute;z-index:10;width:44px;height:44px;touch-action:none;display:none}
.brcode-handle::after{content:'';position:absolute;top:0;width:24px;height:24px;background:var(--vscode-button-background);border-radius:50%}
.brcode-handle.start::after{right:10px;border-top-right-radius:0}
.brcode-handle.end::after{left:10px;border-top-left-radius:0}
.brcode-breakpoint{background:var(--vscode-debugIcon-breakpointForeground);border-radius:50%;width:10px!important;height:10px!important;margin-left:6px;margin-top:6px}
</style>
</head>
<body>
<div id="eds"><div id="ed"></div><div id="gap"></div><div id="ed1"></div></div>
<div id="diff" style="display:none"></div>
<script>
// The address carries the theme's kind and background, so the first frame has them whatever arrives later.
// The whole theme comes with the first message after "ready".
var start = /^#(vs|vs-dark|hc-black|hc-light),([0-9a-f]{6})$/.exec(location.hash);
window.brcodeTheme = start ? { base: start[1], colors: { 'editor.background': '#' + start[2] } } : { base: 'vs-dark', colors: {} };
function setThemeVariables(colors) {
  Object.keys(colors).forEach(function (id) {
    document.documentElement.style.setProperty('--vscode-' + id.split('.').join('-'), colors[id]);
  });
}
setThemeVariables(window.brcodeTheme.colors);
self.MonacoEnvironment = {
  getWorkerUrl: function () {
    return URL.createObjectURL(new Blob([
      "self.MonacoEnvironment={baseUrl:'file:///android_asset/monaco/'};",
      "importScripts('file:///android_asset/monaco/vs/base/worker/workerMain.js');"
    ], {type:'text/javascript'}));
  }
};
</script>
<script src="file:///android_asset/monaco/vs/loader.js"></script>
<script>
require.config({ paths: { vs: 'file:///android_asset/monaco/vs' } });
require(['vs/editor/editor.main'], function () {
  var theme = window.brcodeTheme;
  // VS Code's colours, and Monaco's own syntax colours for a built-in theme. One name for every theme: Monaco redraws when it is defined again.
  function defineTheme() {
    // A theme with its own syntax colours takes nothing from Monaco's: what it does not colour is the editor foreground.
    monaco.editor.defineTheme('brcode', { base: theme.base, inherit: !theme.rules, rules: theme.rules || [], colors: theme.colors });
  }
  defineTheme();
  var editorTheme = 'brcode';
  var EDITOR_OPTIONS = {
    theme: editorTheme,
    automaticLayout: true,
    minimap: { enabled: false },
    fontSize: 12,
    lineHeight: 18,
    lineNumbers: 'on',
    glyphMargin: true,
    // Extension semantic tokens only show when this is on for every theme.
    'semanticHighlighting.enabled': true,
    mouseWheelZoom: false,
    // The app draws the selection toolbar; Monaco's DOM menu closes on touch before a pick lands.
    contextmenu: false,
    // Pin the textarea input path: EditContext (WebView 121+) is untested with Gboard here.
    editContext: false
  };
  // Split editor: one editor per group (0 left, 1 right). Two groups that show the same uri share one
  // text model, so the file is one buffer with two views. focused is the group that last took focus.
  var groups = [];
  var focused = 0;
  // Page-wide, so a uri's versionId keeps increasing whichever group edits it (KTD9).
  var versionClock = 0;
  var completeRequestId = 0;
  // requestId -> resolve of the provider promise waiting on the host's completions message.
  var pendingCompletions = {};
  var completionKinds = {
    function: monaco.languages.CompletionItemKind.Function,
    method: monaco.languages.CompletionItemKind.Method,
    variable: monaco.languages.CompletionItemKind.Variable,
    class: monaco.languages.CompletionItemKind.Class,
    keyword: monaco.languages.CompletionItemKind.Keyword
  };
  // Extension host completions (U7): ask the host with the buffer at this versionId and
  // answer when it replies (or empty after 3 s). Registered per language id so Monaco puts
  // it in the same score group as the worker providers and merges both lists.
  // ponytail: languages registered after load (none today) get no extension completions.
  var hostCompletions = {
    triggerCharacters: ['.'],
    provideCompletionItems: function (modelRef, position) {
      var g = groupForModel(modelRef);
      if (!g) {
        return { suggestions: [] };
      }
      var requestId = ++completeRequestId;
      return new Promise(function (resolve) {
        var timer = setTimeout(function () { delete pendingCompletions[requestId]; resolve([]); }, 3000);
        pendingCompletions[requestId] = function (items) { clearTimeout(timer); resolve(items); };
        // ponytail: the whole buffer rides on each request; send deltas if big files lag.
        post({
          type: 'complete',
          requestId: requestId,
          position: {
            line: position.lineNumber,
            column: position.column,
            uri: g.uri || undefined,
            text: modelRef.getValue(),
            versionId: g.version
          }
        }, g);
      }).then(function (items) {
        var word = modelRef.getWordUntilPosition(position);
        var range = {
          startLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endLineNumber: position.lineNumber,
          endColumn: position.column
        };
        return {
          suggestions: items.map(function (item) {
            return {
              label: item.label,
              kind: completionKinds[item.kind] || monaco.languages.CompletionItemKind.Text,
              insertText: item.insertText,
              insertTextRules: item.snippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
              detail: item.detail,
              range: range
            };
          }),
          incomplete: false
        };
      });
    }
  };
  monaco.languages.getLanguages().forEach(function (lang) {
    monaco.languages.registerCompletionItemProvider(lang.id, hostCompletions);
  });
  // Formatting, rename and signature help (A2.1): the host lists the providers the extension host
  // registered; each becomes a Monaco provider per language that asks the host with the buffer
  // at this versionId. The list replaces the previous one on every change.
  // shortcut: a provider slower than 3 s (rename 25 s) counts as no answer, raise the limit if a language server needs more.
  var featureRequestId = 0;
  var pendingFeatures = {};
  var hostProviders = [];
  // m is the model the provider was asked about; commands that name none use the focused group's.
  function hostFeature(m, name, args, timeoutMs) {
    var requestId = ++featureRequestId;
    var g = (m && groupForModel(m)) || groups[focused];
    return new Promise(function (resolve) {
      var timer = setTimeout(function () { delete pendingFeatures[requestId]; resolve(null); }, timeoutMs || 3000);
      pendingFeatures[requestId] = function (result) { clearTimeout(timer); resolve(result); };
      args.uri = g.uri || undefined;
      args.text = g.model.getValue();
      args.versionId = g.version;
      post({ type: 'feature', requestId: requestId, name: name, args: args }, g);
    });
  }
  function groupForModel(m) {
    var all = groups.filter(function (g) { return g && g.model === m; });
    return all.filter(function (g) { return g.index === focused; })[0] || all[0] || null;
  }
  function shows(m) { return groupForModel(m) !== null; }
  function atPosition(handle, position, extra) {
    var args = { handle: handle, line: position.lineNumber, column: position.column };
    Object.keys(extra || {}).forEach(function (key) { args[key] = extra[key]; });
    return args;
  }
  function hostProvider(p) {
    var h = p.handle;
    if (p.kind === 'formatDocument') {
      return [monaco.languages.registerDocumentFormattingEditProvider, {
        displayName: 'Extension',
        provideDocumentFormattingEdits: function (m, options) {
          return shows(m) ? hostFeature(m, 'provideDocumentFormattingEdits', { handle: h, options: options }) : null;
        }
      }];
    }
    if (p.kind === 'formatRange') {
      return [monaco.languages.registerDocumentRangeFormattingEditProvider, {
        displayName: 'Extension',
        provideDocumentRangeFormattingEdits: function (m, range, options) {
          return shows(m) ? hostFeature(m, 'provideDocumentRangeFormattingEdits', { handle: h, range: range, options: options }) : null;
        }
      }];
    }
    if (p.kind === 'formatOnType') {
      return [monaco.languages.registerOnTypeFormattingEditProvider, {
        autoFormatTriggerCharacters: p.triggers || [],
        provideOnTypeFormattingEdits: function (m, position, ch, options) {
          return shows(m) ? hostFeature(m, 'provideOnTypeFormattingEdits', atPosition(h, position, { ch: ch, options: options })) : null;
        }
      }];
    }
    if (p.kind === 'rename') {
      return [monaco.languages.registerRenameProvider, {
        provideRenameEdits: function (m, position, newName) {
          return shows(m) ? hostFeature(m, 'provideRenameEdits', atPosition(h, position, { newName: newName }), 25000).then(function (r) { return r || undefined; }) : undefined;
        },
        resolveRenameLocation: function (m, position) {
          return shows(m) ? hostFeature(m, 'resolveRenameLocation', atPosition(h, position)).then(function (r) { return r || undefined; }) : undefined;
        }
      }];
    }
    if (p.kind === 'codeAction') {
      return [monaco.languages.registerCodeActionProvider, {
        provideCodeActions: function (m, range, context) {
          if (!shows(m)) { return undefined; }
          // The host runs the edit and command itself, so each action only names its place in the list.
          var ctx = { only: context.only, trigger: context.trigger };
          return hostFeature(m, 'provideCodeActions', { handle: h, range: range, codeContext: ctx }).then(function (list) {
            if (!list) { return undefined; }
            return {
              actions: list.actions.map(function (action, index) {
                action.command = { id: 'brcode.codeAction', title: action.title, arguments: [h, list.cacheId, index] };
                return action;
              }),
              dispose: function () { hostFeature(m, 'releaseCodeActions', { handle: h, cacheId: list.cacheId }); }
            };
          });
        }
      }, { providedCodeActionKinds: p.kinds }];
    }
    if (p.kind === 'references') {
      return [monaco.languages.registerReferenceProvider, {
        provideReferences: function (m, position, context) {
          if (!shows(m)) { return undefined; }
          return hostFeature(m, 'provideReferences', atPosition(h, position, { includeDeclaration: context.includeDeclaration })).then(function (list) {
            // The host sends only locations in this buffer, so each one lives in the current model.
            return (list || []).map(function (l) { return { uri: m.uri, range: l.range }; });
          });
        }
      }];
    }
    if (p.kind === 'documentHighlight') {
      return [monaco.languages.registerDocumentHighlightProvider, {
        provideDocumentHighlights: function (m, position) {
          return shows(m) ? hostFeature(m, 'provideDocumentHighlights', atPosition(h, position)).then(function (list) { return list || undefined; }) : undefined;
        }
      }];
    }
    if (p.kind === 'documentSymbol') {
      return [monaco.languages.registerDocumentSymbolProvider, {
        displayName: 'Extension',
        provideDocumentSymbols: function (m) {
          return shows(m) ? hostFeature(m, 'provideDocumentSymbols', { handle: h }).then(function (list) { return list || undefined; }) : undefined;
        }
      }];
    }
    if (p.kind === 'foldingRange') {
      return [monaco.languages.registerFoldingRangeProvider, {
        provideFoldingRanges: function (m) {
          if (!shows(m)) { return undefined; }
          return hostFeature(m, 'provideFoldingRanges', { handle: h }).then(function (list) {
            return list ? list.map(function (r) {
              return { start: r.start, end: r.end, kind: r.kind ? monaco.languages.FoldingRangeKind.fromValue(r.kind) : undefined };
            }) : undefined;
          });
        }
      }];
    }
    if (p.kind === 'documentLink') {
      return [monaco.languages.registerLinkProvider, {
        provideLinks: function (m) {
          return shows(m) ? hostFeature(m, 'provideDocumentLinks', { handle: h }).then(function (list) { return { links: list || [] }; }) : undefined;
        }
      }];
    }
    if (p.kind === 'inlayHint') {
      return [monaco.languages.registerInlayHintsProvider, {
        provideInlayHints: function (m, range) {
          if (!shows(m)) { return undefined; }
          return hostFeature(m, 'provideInlayHints', { handle: h, range: range }).then(function (hints) {
            return { hints: hints || [], dispose: function () {} };
          });
        }
      }];
    }
    if (p.kind === 'codeLens') {
      return [monaco.languages.registerCodeLensProvider, {
        provideCodeLenses: function (m) {
          if (!shows(m)) { return undefined; }
          return hostFeature(m, 'provideCodeLenses', { handle: h }).then(function (list) {
            if (!list) { return undefined; }
            return {
              lenses: list.lenses.map(function (lens) {
                // The host runs the command itself, so a lens only names its place in the list.
                var command = lens.title === undefined ? undefined : lensCommand(h, list.cacheId, lens.index, lens.title);
                return { range: lens.range, command: command, cacheId: list.cacheId, index: lens.index };
              }),
              dispose: function () { hostFeature(m, 'releaseCodeLenses', { handle: h, cacheId: list.cacheId }); }
            };
          });
        },
        resolveCodeLens: function (m, lens) {
          return hostFeature(m, 'resolveCodeLens', { handle: h, cacheId: lens.cacheId, index: lens.index }).then(function (resolved) {
            return resolved ? { range: lens.range, command: lensCommand(h, lens.cacheId, lens.index, resolved.title) } : lens;
          });
        }
      }];
    }
    if (p.kind === 'selectionRange') {
      return [monaco.languages.registerSelectionRangeProvider, {
        provideSelectionRanges: function (m, positions) {
          if (!shows(m)) { return undefined; }
          var asked = positions.map(function (pos) { return { lineNumber: pos.lineNumber, column: pos.column }; });
          return hostFeature(m, 'provideSelectionRanges', { handle: h, positions: asked }).then(function (list) { return list || undefined; });
        }
      }];
    }
    if (p.kind === 'semanticTokens') {
      return [monaco.languages.registerDocumentSemanticTokensProvider, {
        getLegend: function () { return p.legend; },
        provideDocumentSemanticTokens: function (m) {
          if (!shows(m)) { return null; }
          return hostFeature(m, 'provideDocumentSemanticTokens', { handle: h }).then(function (tokens) {
            return tokens ? { data: new Uint32Array(tokens.data) } : null;
          });
        },
        releaseDocumentSemanticTokens: function () {}
      }];
    }
    if (p.kind === 'inlineCompletion') {
      return [monaco.languages.registerInlineCompletionsProvider, {
        provideInlineCompletions: function (m, position, context) {
          if (!shows(m)) { return undefined; }
          var chosen = context.selectedSuggestionInfo;
          var inline = { triggerKind: context.triggerKind, selectedSuggestionInfo: chosen ? { range: chosen.range, text: chosen.text } : undefined };
          return hostFeature(m, 'provideInlineCompletions', atPosition(h, position, { inline: inline })).then(function (list) {
            if (!list) { return undefined; }
            return {
              items: list.items.map(function (item) {
                // The host runs the accept command itself, so an item only names its place in the list.
                var command = item.hasCommand ? { id: 'brcode.inlineCompletion', title: '', arguments: [h, list.pid, item.index] } : undefined;
                return { insertText: item.insertText, range: item.range, command: command };
              }),
              pid: list.pid
            };
          });
        },
        disposeInlineCompletions: function (list, reason) {
          hostFeature(null, 'releaseInlineCompletions', { handle: h, pid: list.pid, reason: { kind: reason.kind } });
        }
      }];
    }
    return [monaco.languages.registerSignatureHelpProvider, {
      signatureHelpTriggerCharacters: p.triggers || [],
      signatureHelpRetriggerCharacters: p.retriggers || [],
      provideSignatureHelp: function (m, position, token, context) {
        if (!shows(m)) { return undefined; }
        var ctx = { triggerKind: context.triggerKind, triggerCharacter: context.triggerCharacter, isRetrigger: context.isRetrigger };
        return hostFeature(m, 'provideSignatureHelp', atPosition(h, position, { context: ctx })).then(function (help) {
          return help ? { value: help, dispose: function () {} } : undefined;
        });
      }
    }];
  }
  // Monaco runs this when the user picks a code action; its promise keeps the list alive until the host is done.
  monaco.editor.registerCommand('brcode.codeAction', function (_accessor, handle, cacheId, index) {
    return hostFeature(null, 'applyCodeAction', { handle: handle, cacheId: cacheId, index: index }, 25000);
  });
  function lensCommand(handle, cacheId, index, title) {
    return { id: 'brcode.codeLens', title: title, arguments: [handle, cacheId, index] };
  }
  // Monaco runs this when a lens is tapped; the host runs the extension command behind it.
  monaco.editor.registerCommand('brcode.codeLens', function (_accessor, handle, cacheId, index) {
    return hostFeature(null, 'runCodeLens', { handle: handle, cacheId: cacheId, index: index }, 25000);
  });
  // Monaco runs this after it accepts ghost text; the host runs the extension command behind it.
  monaco.editor.registerCommand('brcode.inlineCompletion', function (_accessor, handle, pid, index) {
    return hostFeature(null, 'runInlineCompletion', { handle: handle, pid: pid, index: index }, 25000);
  });
  // Monaco runs a lens on mouse up only, and a finger tap sends none, so a tap on a lens replays it as a mouse press.
  var lensTouch = null;
  document.addEventListener('touchstart', function (e) {
    var t = e.touches[0];
    lensTouch = e.touches.length === 1 && e.target.closest && e.target.closest('.codelens-decoration a') ? { x: t.clientX, y: t.clientY } : null;
  }, true);
  document.addEventListener('touchend', function (e) {
    var t = e.changedTouches[0];
    var start = lensTouch;
    lensTouch = null;
    if (!start || Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10) { return; }
    var lens = document.elementFromPoint(t.clientX, t.clientY);
    lens = lens && lens.closest('.codelens-decoration a');
    if (!lens) { return; }
    var press = { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY, button: 0, buttons: 1 };
    lens.dispatchEvent(new MouseEvent('mousedown', press));
    lens.dispatchEvent(new MouseEvent('mouseup', press));
  }, true);
  // Monaco's own menu closes on touch before a pick lands, so Quick Fix and Refactor list the
  // actions in the app's pick list: the app asks here, then applies a pick with applyCodeAction.
  var codeActionProviders = [];
  function collectCodeActions(only, g) {
    var lang = g.model.getLanguageId();
    var range = g.editor.getSelection();
    var asking = codeActionProviders.filter(function (p) {
      return p.languages.indexOf(lang) >= 0 || p.languages.indexOf('*') >= 0;
    }).map(function (p) {
      return hostFeature(g.model, 'provideCodeActions', { handle: p.handle, range: range, codeContext: { only: only, trigger: 1 } }).then(function (list) {
        var shown = [];
        (list ? list.actions : []).forEach(function (a, index) {
          // As VS Code: a provider may ignore the requested kind, so its other kinds are dropped here.
          var kind = a.kind || '';
          if (!a.disabled && (kind === only || kind.indexOf(only + '.') === 0)) {
            shown.push({ title: a.title, kind: a.kind, isPreferred: a.isPreferred, handle: p.handle, cacheId: list.cacheId, index: index });
          }
        });
        return shown;
      });
    });
    return Promise.all(asking).then(function (lists) { return [].concat.apply([], lists); });
  }
  function registerProviders(items) {
    hostProviders.forEach(function (d) { d.dispose(); });
    hostProviders = [];
    codeActionProviders = items.filter(function (p) { return p.kind === 'codeAction'; });
    items.forEach(function (p) {
      var entry = hostProvider(p);
      (p.languages || []).forEach(function (lang) {
        hostProviders.push(entry[0].call(monaco.languages, lang, entry[1], entry[2]));
      });
    });
  }
  // g names the group an event came from; the app tells its groups apart by it.
  function post(msg, g) {
    if (g) { msg.group = g.index; }
    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }
  var refocusing = false;
  var modifiers = { held: false, locked: false };
  // The own shortcuts of the app, as ctrl+shift+p: on a hardware keyboard they go to the app, every other key to Monaco.
  var appChords = [];
  // Hot exit (R2): stream the dirty model's text, debounced, with a versionId that
  // increases on every change for the whole page lifetime (KTD9).
  function flushBuffer(g) {
    if (!g.timer) { return; }
    clearTimeout(g.timer);
    g.timer = null;
    if (g.dirty && g.uri) {
      post({ type: 'bufferText', uri: g.uri, text: g.model.getValue(), versionId: g.version }, g);
    }
  }
  // The other shown groups that show the same text model as g.
  function peers(g) {
    return groups.filter(function (h) { return h && h !== g && h.shown && h.model === g.model; });
  }
  function postDirty(g) { post({ type: 'dirty', dirty: g.dirty }, g); }
  // The edits just applied are already on disk (a replace): no dirty mark, no unsaved text for hot exit.
  function markSaved(g) {
    var shared = [g].concat(peers(g));
    shared.forEach(function (h) { clearTimeout(h.timer); h.timer = null; h.dirty = false; });
    shared.forEach(postDirty);
    if (g.uri) { post({ type: 'savedText', uri: g.uri, text: g.model.getValue(), versionId: g.version }, g); }
  }
  // A replace and the app take turns with the text here, the only place the user types. Each request is
  // answered after whatever text it made the page send. The number only has to grow, over a reload too.
  var answers = Date.now();
  function answer(what) { post({ type: 'savedText', uri: 'brcode:page/' + what, text: '', versionId: ++answers }); }
  function unixLines(text) { return String(text).replace(/^\\uFEFF/, '').replace(/\\r\\n?/g, '\\n'); }
  // False: the shown file no longer holds the text the app worked from (\`from\`), so it stays as the user has it.
  function replaceShown(edits, saved) {
    var head = edits[0];
    var g = groups.filter(function (h) { return h && h.shown && h.uri === head.uri; })[0];
    if (!g) { return true; }
    if (unixLines(g.model.getValue()) !== unixLines(head.from)) { flushBuffer(g); return false; }
    g.editor.pushUndoStop();
    g.editor.executeEdits('brcode-replace', edits.map(function (edit) {
      return { range: head.whole ? g.model.getFullModelRange() : monacoRange(edit.range), text: String(edit.text), forceMoveMarkers: true };
    }));
    g.editor.pushUndoStop();
    if (saved) { markSaved(g); }
    return true;
  }
  function onContentChange(g) {
    if (g.loading) { return; }
    if (selecting && selecting.model === g.model) { endMenu(); }
    g.version = ++versionClock;
    g.dirty = true;
    post({ type: 'dirty', dirty: true }, g);
    clearTimeout(g.timer);
    g.timer = null;
    // Sharers hold one buffer: only the lowest group streams its text.
    if (!peers(g).some(function (h) { return h.index < g.index; })) {
      g.timer = setTimeout(function () { flushBuffer(g); }, 300);
    }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { groups.forEach(function (g) { if (g) { flushBuffer(g); } }); }
  });
  // A1: the extension host sees the selection and the visible lines; the app throttles the stream.
  function toRange(r) {
    return { startLine: r.startLineNumber, startColumn: r.startColumn, endLine: r.endLineNumber, endColumn: r.endColumn };
  }
  function monacoRange(r) {
    return new monaco.Range(r.startLine, r.startColumn, r.endLine, r.endColumn);
  }
  // Monaco's own touch handling places the caret (R5), but its focus() runs inside a
  // preventDefault-ed touchend, so Android never raises the soft keyboard. Re-focusing
  // after Monaco's tap (still within the user activation) does. Swipes are not taps.
  // Without Android focus on the WebView (tap on non-editable content) ask the host for it
  // and raise the keyboard once it lands.
  // ponytail: blur+focus per tap; Gboard verified on API 34. Other IMEs: re-run the KTD12 spike.
  function raiseKeyboard() {
    var ta = document.activeElement;
    if (ta && ta.classList.contains('inputarea')) { refocusing = true; ta.inputMode = ''; ta.blur(); ta.focus(); refocusing = false; }
  }
  // Monaco's own fields (find, rename) open no keyboard either while a physical one keeps it closed.
  document.addEventListener('focusin', function (e) {
    var t = e.target;
    if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA') || t.classList.contains('inputarea')) { return; }
    if (window.brcodePhysical && !window.brcodeKeyboardUp) { t.brcodeQuiet = true; t.inputMode = 'none'; }
    else if (t.brcodeQuiet) { t.brcodeQuiet = false; t.inputMode = ''; }
  }, true);
  function takeFocus(g) {
    if (focused !== g.index) {
      focused = g.index;
      post({ type: 'focusGroup' }, g);
    }
  }
  function makeGroup(index, el) {
    var inherited = groups[0] ? groups[0].editor.getRawOptions() : EDITOR_OPTIONS;
    var model = monaco.editor.createModel('', 'plaintext');
    var editor = monaco.editor.create(el, Object.assign({}, inherited, { model: model, theme: editorTheme }));
    var g = {
      index: index, el: el, editor: editor, model: model, shown: index === 0,
      uri: null, dirty: false, version: 0, timer: null, loading: false,
      breakpoints: [], decorations: editor.createDecorationsCollection([]),
      input: editor.getDomNode().querySelector('textarea.inputarea')
    };
    editor.onDidChangeModelContent(function () { onContentChange(g); });
    editor.onDidFocusEditorText(function () {
      takeFocus(g);
      // Monaco marks a quiet focus() as focused even while another Android view has the focus.
      if (!refocusing && document.hasFocus()) { post({ type: 'focus', focused: true }, g); }
    });
    editor.onDidBlurEditorText(function () { if (!refocusing) { post({ type: 'focus', focused: false }, g); } });
    editor.onDidChangeCursorPosition(function (e) {
      post({ type: 'cursor', line: e.position.lineNumber, column: e.position.column }, g);
    });
    editor.onDidChangeCursorSelection(function () {
      if (selecting === g) {
        if (editor.getSelection().isEmpty() && !dragging) { endMenu(); }
        else if (dragging) { placeSelection(g); }
        else { postMenu(g); }
      }
      var visible = editor.getVisibleRanges()[0];
      post({ type: 'selection', selection: toRange(editor.getSelection()), visibleRange: visible ? toRange(visible) : undefined }, g);
    });
    // The keyboard stays down until a gesture or the app allows it; a new group follows the first.
    g.input.inputMode = groups[0] ? groups[0].input.inputMode : 'none';
    el.addEventListener('-monaco-gesturetap', function (e) {
      // Content widgets (suggest, hover) sit inside lines-content and keep their own taps.
      var t = e.initialTarget;
      var onText = !!(t && t.closest && t.closest('.lines-content') && !t.closest('[widgetid]'));
      clearTimeout(tapHintTimer);
      // A hold that lifts before Monaco's own 700 ms arrives as a tap, which would drop the selection.
      if (held) { holdLiftAt = Date.now(); e.stopPropagation(); return; }
      endMenu();
      // Monaco still counted the swallowed lift, so a quick tap after a hold is not a double tap.
      var tapCount = e.tapCount === 2 && Date.now() - holdLiftAt < 450 ? 1 : e.tapCount;
      // A physical keyboard: Monaco places the caret or selects, and only the app may open the keyboard.
      if (window.brcodePhysical) {
        if (!window.brcodeKeyboardUp) { g.input.inputMode = 'none'; }
        if (!document.hasFocus()) { post({ type: 'requestFocus' }, g); }
        post({ type: 'physicalTap' }, g);
        return;
      }
      var action = tapAction(openOn, g.input.inputMode === 'none', tapCount, onText);
      if (action !== 'raise') {
        if (!document.hasFocus()) { post({ type: 'requestFocus' }, g); }
        if (action === 'place' && onText && tapCount === 1) {
          // After the double-tap window, so a double tap shows no hint.
          var y = e.pageY;
          tapHintTimer = setTimeout(function () { post({ type: 'tapHint', y: y }, g); }, TAP_HINT_DELAY_MS);
        }
        if (action === 'open' || action === 'close') {
          // Capture phase: Monaco's own tap handler never runs, so no word is selected.
          e.stopPropagation();
          post({ type: action === 'open' ? 'openKeyboard' : 'closeKeyboard' }, g);
        }
        return;
      }
      if (document.hasFocus()) {
        setTimeout(raiseKeyboard, 0);
        return;
      }
      var tapAt = Date.now();
      window.addEventListener('focus', function () {
        if (Date.now() - tapAt < 1000) { raiseKeyboard(); }
      }, {once: true});
      post({ type: 'requestFocus' }, g);
    }, true);
    // On Android Monaco mirrors only the current word into the textarea. With the caret at
    // its start Gboard sends a real Backspace keydown, which Monaco drops while it thinks a
    // composition is open (Gboard's composing region from the tap). The textarea has nothing
    // to delete there anyway, so delete in the model.
    g.input.addEventListener('keydown', function (e) {
      if (e.keyCode === 8 && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
          && g.input.selectionStart === 0 && g.input.selectionEnd === 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        editor.trigger('keyboard', 'deleteLeft', null);
      }
    }, true);
    // A modifier of the extra keys bar is on: the key typed next belongs to it and is not text.
    function takeChord(e, key) {
      if (!modifiers.held || !key || [...key].length !== 1 && !/^[A-Z]/.test(key)) { return; }
      e.preventDefault();
      e.stopImmediatePropagation();
      modifiers.held = modifiers.locked;
      post({ type: 'chord', key: key }, g);
    }
    g.input.addEventListener('keydown', function (e) {
      var mods = [e.ctrlKey || e.metaKey ? 'ctrl' : '', e.shiftKey ? 'shift' : '', e.altKey ? 'alt' : ''].filter(Boolean);
      if (!e.isTrusted || !e.key || appChords.indexOf(mods.concat(e.key.toLowerCase()).join('+')) < 0) { return; }
      e.preventDefault();
      e.stopImmediatePropagation();
      post({ type: 'chord', key: e.key, mods: mods }, g);
    }, true);
    g.input.addEventListener('beforeinput', function (e) { takeChord(e, e.inputType === 'insertLineBreak' ? 'Enter' : e.data); }, true);
    g.input.addEventListener('keydown', function (e) {
      if (e.isTrusted && e.keyCode !== 229 && !/^(Control|Alt|Shift|Meta|Unidentified)$/.test(e.key)) { takeChord(e, e.key); }
    }, true);
    var holdTimer;
    var holdFrom = { x: 0, y: 0 };
    function cancelHold() { clearTimeout(holdTimer); }
    el.addEventListener('touchstart', function (e) {
      cancelHold();
      held = false;
      var t = e.touches[0];
      var on = t.target;
      if (e.touches.length !== 1 || !on || !on.closest || !on.closest('.lines-content') || on.closest('[widgetid]')) { return; }
      holdFrom = { x: t.clientX, y: t.clientY };
      holdTimer = setTimeout(function () {
        var hit = editor.getTargetAtClientPoint(holdFrom.x, holdFrom.y);
        if (hit && hit.position) { showMenu(g, hit.position); }
      }, HOLD_MS);
    }, { capture: true, passive: true });
    el.addEventListener('touchmove', function (e) {
      var t = e.touches[0];
      if (Math.abs(t.clientX - holdFrom.x) > 10 || Math.abs(t.clientY - holdFrom.y) > 10) { cancelHold(); }
    }, { capture: true, passive: true });
    el.addEventListener('touchend', cancelHold, true);
    el.addEventListener('touchcancel', cancelHold, true);
    // A mouse right-click, or Monaco's own long-press gesture.
    editor.onContextMenu(function (e) {
      if (e.event && e.event.preventDefault) { e.event.preventDefault(); }
      var type = e.target.type;
      var types = monaco.editor.MouseTargetType;
      if (e.target.position && (type === types.CONTENT_TEXT || type === types.CONTENT_EMPTY)) {
        cancelHold();
        showMenu(g, e.target.position);
      }
    });
    editor.onMouseDown(function (e) {
      if (e.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && e.target.position) {
        // The tap may land in the unfocused group: the app must know whose file the breakpoint is in.
        takeFocus(g);
        post({ type: 'toggleBreakpoint', line: e.target.position.lineNumber }, g);
      }
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Space, function () {
      editor.trigger('brcode', 'editor.action.triggerSuggest', {});
    });
    return g;
  }
  // Text selection by touch: a long-press selects the word, the page draws the two handles and the app
  // draws the toolbar. selecting is the group that has them.
  var HOLD_MS = 500;
  var holdLiftAt = 0;
  var selecting = null;
  var held = false;
  var dragging = false;
  var menuTimer;
  // The MenuId.EditorContext entries of vendor/vscode src/vs/editor/contrib (plus Toggle Line Comment).
  // shortcut: Monaco's API cannot list a menu, so the ids are fixed; extend when VS Code adds an entry.
  var MENU_ACTIONS = [
    'editor.action.revealDefinition', 'editor.action.revealDeclaration', 'editor.action.goToTypeDefinition',
    'editor.action.goToImplementation', 'editor.action.goToReferences', 'editor.action.peekDefinition',
    'editor.action.peekDeclaration', 'editor.action.peekTypeDefinition', 'editor.action.peekImplementation',
    'editor.action.referenceSearch.trigger', 'editor.action.quickOutline', 'editor.action.rename',
    'editor.action.changeAll', 'editor.action.formatDocument', 'editor.action.formatSelection',
    'editor.action.refactor', 'editor.action.sourceAction', 'editor.action.commentLine', 'editor.action.quickCommand'
  ];
  // The app answers these with its own commands, so Monaco need not support them.
  var APP_ACTIONS = ['editor.action.revealDefinition', 'editor.action.refactor', 'editor.action.quickCommand'];
  function menuActions(editor) {
    return MENU_ACTIONS.map(function (id) { return editor.getAction(id); }).filter(function (a) {
      return a && (APP_ACTIONS.indexOf(a.id) >= 0 || a.isSupported());
    }).map(function (a) { return { id: a.id, label: a.label }; });
  }
  // Moves the handles to the selection ends; returns its top and bottom in page px, or null when out of view.
  function placeSelection(g) {
    var sel = g.editor.getSelection();
    var from = g.editor.getScrolledVisiblePosition(sel.getStartPosition());
    var to = g.editor.getScrolledVisiblePosition(sel.getEndPosition());
    var box = g.el.getBoundingClientRect();
    [from, to].forEach(function (p, i) {
      var y = p ? p.top + p.height : -1;
      var handle = g.handles[i];
      handle.style.display = !sel.isEmpty() && y > 0 && y <= box.height ? 'block' : 'none';
      if (p) {
        handle.style.left = (p.left - (i ? 10 : 34)) + 'px';
        handle.style.top = y + 'px';
      }
    });
    if (!from || !to || to.top + to.height <= 0 || from.top >= box.height) { return null; }
    return { top: box.top + Math.max(0, from.top), bottom: box.top + Math.min(box.height, to.top + to.height) };
  }
  function postMenu(g) {
    clearTimeout(menuTimer);
    var at = placeSelection(g);
    if (!at) {
      post({ type: 'selectionMenu', hide: true }, g);
      return;
    }
    post({ type: 'selectionMenu', top: at.top, bottom: at.bottom, hasSelection: !g.editor.getSelection().isEmpty(), actions: menuActions(g.editor) }, g);
  }
  function endMenu() {
    var g = selecting;
    if (!g) { return; }
    selecting = null;
    dragging = false;
    clearTimeout(menuTimer);
    g.handles.forEach(function (h) { h.style.display = 'none'; });
    post({ type: 'selectionMenu', hide: true }, g);
  }
  function showMenu(g, position) {
    // A hold in the other group leaves no handles behind in this one.
    endMenu();
    takeFocus(g);
    var word = g.model.getWordAtPosition(position);
    if (word) {
      g.editor.setSelection(new monaco.Selection(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn));
    } else {
      g.editor.setPosition(position);
    }
    held = true;
    if (!g.handles) { makeHandles(g); }
    selecting = g;
    postMenu(g);
  }
  // Handles sit beside the editor, not inside it, so Monaco's gestures never see a drag that starts on one.
  function makeHandles(g) {
    g.handles = ['start', 'end'].map(function (side) {
      var handle = document.createElement('div');
      var grab = null;
      handle.className = 'brcode-handle ' + side;
      handle.setAttribute('aria-label', side === 'start' ? 'Selection start handle' : 'Selection end handle');
      function own(e) { e.preventDefault(); e.stopPropagation(); }
      handle.addEventListener('touchstart', function (e) {
        own(e);
        var sel = g.editor.getSelection();
        var moved = side === 'start' ? sel.getStartPosition() : sel.getEndPosition();
        var p = g.editor.getScrolledVisiblePosition(moved);
        if (!p) { return; }
        var box = g.el.getBoundingClientRect();
        var t = e.touches[0];
        // The finger is on the handle, below the text: aim at the line by the same offset while it moves.
        grab = {
          anchor: side === 'start' ? sel.getEndPosition() : sel.getStartPosition(),
          dx: t.clientX - (box.left + p.left),
          dy: t.clientY - (box.top + p.top + p.height / 2)
        };
        dragging = true;
        clearTimeout(menuTimer);
        post({ type: 'selectionMenu', hide: true }, g);
      }, { passive: false });
      handle.addEventListener('touchmove', function (e) {
        own(e);
        if (!grab || !dragging) { return; }
        var t = e.touches[0];
        var hit = g.editor.getTargetAtClientPoint(t.clientX - grab.dx, t.clientY - grab.dy);
        var to = hit && hit.position;
        var a = grab.anchor;
        if (to && (to.lineNumber !== a.lineNumber || to.column !== a.column)) {
          g.editor.setSelection(new monaco.Selection(a.lineNumber, a.column, to.lineNumber, to.column));
        }
      }, { passive: false });
      function drop(e) {
        own(e);
        grab = null;
        dragging = false;
        if (selecting === g) { postMenu(g); }
      }
      handle.addEventListener('touchend', drop);
      handle.addEventListener('touchcancel', drop);
      g.el.appendChild(handle);
      return handle;
    });
    g.editor.onDidScrollChange(function (e) {
      if (selecting !== g || dragging || !(e.scrollTopChanged || e.scrollLeftChanged)) { return; }
      // As Android does: the toolbar leaves while the text moves and returns when it rests.
      clearTimeout(menuTimer);
      placeSelection(g);
      post({ type: 'selectionMenu', hide: true }, g);
      menuTimer = setTimeout(function () { postMenu(g); }, 300);
    });
  }
  function groupAt(index) {
    var i = index === 1 ? 1 : 0;
    if (!groups[i]) { groups[i] = makeGroup(i, document.getElementById(i ? 'ed1' : 'ed')); }
    return groups[i];
  }
  // Swaps the group's model; the old one is disposed when no group shows it any more.
  function useModel(g, next) {
    var old = g.model;
    if (old === next) { return; }
    g.model = next;
    g.editor.setModel(next);
    if (!groups.some(function (h) { return h && h.model === old; })) { old.dispose(); }
  }
  // The group gets an empty model of its own, so what it showed before can go on in another group.
  function detach(g) {
    useModel(g, monaco.editor.createModel('', 'plaintext'));
    g.uri = null;
    g.dirty = false;
  }
  function markerSeverity(sev) {
    if (sev === 'warning') { return monaco.MarkerSeverity.Warning; }
    if (sev === 'info') { return monaco.MarkerSeverity.Info; }
    if (sev === 'hint') { return monaco.MarkerSeverity.Hint; }
    return monaco.MarkerSeverity.Error;
  }
  function updateBreakpointDecorations(g, lines) {
    g.breakpoints = g.editor.deltaDecorations(g.breakpoints, lines.map(function (line) {
      return {
        range: new monaco.Range(line, 1, line, 1),
        options: {
          isWholeLine: true,
          glyphMarginClassName: 'brcode-breakpoint',
          glyphMarginHoverMessage: { value: 'Breakpoint' }
        }
      };
    }));
  }
  // Extension decorations: one CSS class per distinct style, injected once. Values are checked so a
  // style cannot close its rule or load a resource.
  var decorationSheet = document.createElement('style');
  document.head.appendChild(decorationSheet);
  var decorationClasses = {};
  var BOX_STYLE = [['backgroundColor', 'background-color'], ['border', 'border'], ['borderColor', 'border-color'], ['borderRadius', 'border-radius'], ['borderStyle', 'border-style'], ['borderWidth', 'border-width'], ['outline', 'outline'], ['outlineColor', 'outline-color'], ['outlineStyle', 'outline-style'], ['outlineWidth', 'outline-width']];
  var TEXT_STYLE = [['color', 'color'], ['fontStyle', 'font-style'], ['fontWeight', 'font-weight'], ['textDecoration', 'text-decoration'], ['opacity', 'opacity'], ['letterSpacing', 'letter-spacing'], ['cursor', 'cursor']];
  var CONTENT_STYLE = BOX_STYLE.concat(TEXT_STYLE, [['margin', 'margin'], ['padding', 'padding']]);
  function cssValue(v) {
    if (v && typeof v === 'object') { v = Object.prototype.hasOwnProperty.call(theme.colors, v.id) ? 'var(--vscode-' + v.id.split('.').join('-') + ')' : null; }
    if (typeof v !== 'string' || v.length > 200 || /[;{}<>"'@*]/.test(v) || v.indexOf(String.fromCharCode(92)) !== -1) { return null; }
    var lower = v.toLowerCase();
    return lower.indexOf('url') !== -1 || lower.indexOf('expression') !== -1 || lower.indexOf('import') !== -1 ? null : v;
  }
  function declarations(o, props) {
    return props.map(function (p) {
      var v = cssValue(o[p[0]]);
      return v ? p[1] + ':' + v + ';' : '';
    }).join('');
  }
  function styleClass(css) {
    if (!css) { return undefined; }
    if (!decorationClasses[css]) {
      decorationClasses[css] = 'brcode-d' + Object.keys(decorationClasses).length;
      decorationSheet.appendChild(document.createTextNode('.' + decorationClasses[css] + '{' + css + '}'));
    }
    return decorationClasses[css];
  }
  function ofKind(o) {
    return /light|^vs$/.test(theme.base) ? o.light : o.dark;
  }
  function sideOf(o, side) {
    return Object.assign({}, o[side], ofKind(o) && ofKind(o)[side]);
  }
  // shortcut: before and after text is Monaco injected text at the range start or end, not a CSS pseudo-element; gutter icons, the overview ruler and hover messages are not drawn.
  function injectedText(c) {
    return typeof c.contentText === 'string' ? { content: c.contentText, inlineClassName: styleClass(declarations(c, CONTENT_STYLE)) } : undefined;
  }
  var lastDecorationItems = [];
  function updateExtensionDecorations(g, items) {
    lastDecorationItems = items;
    var all = [];
    items.forEach(function (item) {
      if (!item || !item.options || !Array.isArray(item.ranges)) { return; }
      var o = Object.assign({}, item.options, ofKind(item.options));
      var box = styleClass(declarations(o, BOX_STYLE));
      var text = styleClass(declarations(o, TEXT_STYLE));
      item.ranges.forEach(function (entry) {
        var own = entry.renderOptions || {};
        all.push({
          range: monacoRange(entry.range),
          options: {
            isWholeLine: o.isWholeLine === true,
            className: box,
            inlineClassName: text,
            before: injectedText(Object.assign({}, sideOf(item.options, 'before'), sideOf(own, 'before'))),
            after: injectedText(Object.assign({}, sideOf(item.options, 'after'), sideOf(own, 'after')))
          }
        });
      });
    });
    g.decorations.set(all);
  }
  // SCM diff (U5): inline, read-only, shown over the hidden buffer editor so its model survives.
  var diffEditor = null;
  // The diff editor is created once and never disposed: Monaco binds its shared hover delegate
  // to the newest editor's services, so disposing it broke every later suggest and hover widget
  // ("InstantiationService has been disposed"). Closing swaps its models out instead.
  function closeDiff() {
    var models = diffEditor && diffEditor.getModel();
    if (!models) { return; }
    diffEditor.setModel(null);
    models.original.dispose();
    models.modified.dispose();
    document.getElementById('diff').style.display = 'none';
    document.getElementById('eds').style.display = '';
    groups.forEach(function (g) { if (g && g.shown) { g.editor.layout(); } });
  }
  function openDiff(msg) {
    closeDiff();
    endMenu();
    document.getElementById('eds').style.display = 'none';
    var host = document.getElementById('diff');
    host.style.display = '';
    var fontSize = groups[0].editor.getOption(monaco.editor.EditorOption.fontSize);
    if (diffEditor) {
      diffEditor.updateOptions({ fontSize: fontSize });
    } else {
      diffEditor = monaco.editor.createDiffEditor(host, {
        theme: editorTheme,
        automaticLayout: true,
        readOnly: true,
        renderSideBySide: false,
        minimap: { enabled: false },
        fontSize: fontSize
      });
    }
    var lang = msg.language || 'plaintext';
    diffEditor.setModel({
      original: monaco.editor.createModel(String(msg.original || ''), lang),
      modified: monaco.editor.createModel(String(msg.modified || ''), lang)
    });
  }
  ${applyKey}
  ${saveAcked}
  ${focusQuietly}
  ${tapAction}
  var openOn = window.brcodeOpenOn === 'singleTap' ? 'singleTap' : 'doubleTap';
  var tapHintTimer;
  // Past Monaco's 400 ms double-tap window (vs/base/browser/touch.ts CLEAR_TAP_COUNT_TIME).
  var TAP_HINT_DELAY_MS = 450;
  function loadInto(g, msg) {
    closeDiff();
    endMenu();
    flushBuffer(g);
    var lang = msg.language || 'plaintext';
    var uri = typeof msg.uri === 'string' ? msg.uri : null;
    var sharers = peers(g);
    var twin = uri === null || sharers.length ? null : groups.filter(function (h) { return h && h !== g && h.shown && h.uri === uri; })[0];
    if (twin) {
      // The file is open in the other group: join its buffer, whose live text beats the text sent.
      useModel(g, twin.model);
      g.uri = uri;
      g.dirty = twin.dirty;
      g.version = twin.version;
    } else {
      // Leaving a buffer another group still shows: start from a model of our own.
      if (sharers.length && g.uri !== uri) { detach(g); }
      monaco.editor.setModelLanguage(g.model, lang);
      var sameDocument = msg.uri === g.uri;
      var affected = [g].concat(peers(g));
      affected.forEach(function (h) { h.loading = true; });
      g.model.setValue(String(msg.text || ''));
      affected.forEach(function (h) { h.loading = false; });
      g.uri = uri;
      // setValue drops every decoration, and the sidecar sends no new set when the document did not change.
      if (sameDocument) { updateExtensionDecorations(g, lastDecorationItems); }
      g.dirty = msg.dirty === true;
      peers(g).forEach(function (h) { h.dirty = g.dirty; postDirty(h); });
    }
    if (msg.focus !== false) {
      takeFocus(g);
      focusQuietly(g.editor, g.input, document.activeElement);
    }
    postDirty(g);
  }
  // Group 1 takes over group 0's place: its buffer moves to group 0's editor, whose old one is dropped.
  function adopt(into, from) {
    flushBuffer(into);
    flushBuffer(from);
    var view = from.editor.saveViewState();
    if (into.model !== from.model) {
      useModel(into, from.model);
      into.uri = from.uri;
      into.dirty = from.dirty;
      into.version = from.version;
      detach(from);
    }
    into.editor.restoreViewState(view);
  }
  function applySplit(msg) {
    endMenu();
    var second = groupAt(1);
    var wasShown = second.shown;
    if (msg.enabled) {
      var f = Number.isFinite(msg.fraction) ? Math.min(0.95, Math.max(0.05, msg.fraction)) : 0.5;
      document.getElementById('ed').style.flex = f + ' 1 0';
      document.getElementById('ed1').style.flex = (1 - f) + ' 1 0';
      second.shown = true;
    } else {
      if (wasShown) {
        if (msg.keep === 1) { adopt(groups[0], second); }
        flushBuffer(second);
        detach(second);
        second.shown = false;
      }
      focused = 0;
    }
    var display = second.shown ? 'block' : 'none';
    document.getElementById('gap').style.display = second.shown ? 'block' : 'none';
    document.getElementById('ed1').style.display = display;
    groups.forEach(function (g) { if (g && g.shown) { g.editor.layout(); } });
  }
  function revealCaret(g) {
    g.editor.layout();
    var caret = g.editor.getPosition();
    if (caret) { g.editor.revealPositionInCenterIfOutsideViewport(caret); }
  }
  // The app asks for the caret when it resizes the web view; the page itself gets its new size later.
  window.addEventListener('resize', function () {
    groups.forEach(function (g) { if (g && g.shown && document.activeElement === g.input) { revealCaret(g); } });
  });
  function onHost(raw) {
    var msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      return;
    }
    if (!msg || typeof msg.type !== 'string') {
      return;
    }
    // Absent group means group 0; a hidden group 1 still answers, its editor exists once asked for.
    var g = groupAt(msg.group);
    var editor = g.editor;
    if (msg.type === 'split') {
      applySplit(msg);
    } else if (msg.type === 'load') {
      loadInto(g, msg);
    } else if (msg.type === 'saveRequest') {
      post({ type: 'text', text: g.model.getValue(), uri: g.uri, versionId: g.version }, g);
    } else if (msg.type === 'saveResult') {
      var saved = [g].concat(peers(g));
      if (saveAcked(msg, g.uri, g.version)) {
        saved.forEach(function (h) {
          clearTimeout(h.timer);
          h.timer = null;
          h.dirty = false;
        });
      }
      saved.forEach(postDirty);
    } else if (msg.type === 'bufferUri' && typeof msg.uri === 'string') {
      [g].concat(peers(g)).forEach(function (h) { h.uri = msg.uri; });
    } else if (msg.type === 'find') {
      var action = editor.getAction('actions.find');
      if (action) { action.run(); }
    } else if (msg.type === 'action' && typeof msg.id === 'string') {
      var editorAction = editor.getAction(msg.id);
      focusQuietly(editor, g.input, document.activeElement);
      // undo, redo and select all are editor commands, not actions: trigger runs them by id.
      if (editorAction) { editorAction.run(); } else { editor.trigger('menu', msg.id, null); }
    } else if (msg.type === 'codeActions' && typeof msg.requestId === 'number') {
      collectCodeActions(msg.only, g).then(function (items) { post({ type: 'codeActions', requestId: msg.requestId, items: items }, g); });
    } else if (msg.type === 'replace') {
      var replace = editor.getAction('editor.action.startFindReplaceAction');
      if (replace) { replace.run(); }
    } else if (msg.type === 'goto' && msg.line > 0) {
      editor.setPosition({ lineNumber: msg.line, column: 1 });
      editor.revealLineInCenter(msg.line);
      focusQuietly(editor, g.input, document.activeElement);
    } else if (msg.type === 'wrap') {
      editor.updateOptions({ wordWrap: msg.enabled ? 'on' : 'off' });
    } else if (msg.type === 'options' && msg.options && typeof msg.options === 'object') {
      editor.updateOptions(msg.options);
    } else if (msg.type === 'font' && msg.size) {
      editor.updateOptions({ fontSize: msg.size, lineHeight: Math.round(msg.size * 1.5) });
    } else if (msg.type === 'diagnostics' && Array.isArray(msg.items)) {
      var markers = msg.items.map(function (item) {
        return {
          startLineNumber: item.line,
          startColumn: item.column,
          endLineNumber: item.endLine,
          endColumn: item.endColumn,
          message: String(item.message || ''),
          source: item.source,
          severity: markerSeverity(item.severity)
        };
      });
      monaco.editor.setModelMarkers(g.model, 'brcode', markers);
    } else if (msg.type === 'completions' && typeof msg.requestId === 'number' && Array.isArray(msg.items)) {
      var answer = pendingCompletions[msg.requestId];
      delete pendingCompletions[msg.requestId];
      if (answer) { answer(msg.items); }
    } else if (msg.type === 'providers' && Array.isArray(msg.items)) {
      registerProviders(msg.items);
    } else if (msg.type === 'featureResult' && typeof msg.requestId === 'number') {
      var featureAnswer = pendingFeatures[msg.requestId];
      delete pendingFeatures[msg.requestId];
      if (featureAnswer) { featureAnswer(msg.result); }
    } else if (msg.type === 'revealCaret') {
      revealCaret(g);
      if (selecting === g) { postMenu(g); }
    } else if (msg.type === 'getSelectionText') {
      var selection = editor.getSelection();
      if (!selection.isEmpty()) {
        post({ type: 'selectionText', text: g.model.getValueInRange(selection), cut: msg.cut === true }, g);
      } else if (msg.line) {
        // As in VS Code, copy and cut without a selection take the line.
        post({ type: 'selectionText', text: g.model.getLineContent(selection.startLineNumber) + g.model.getEOL(), cut: false }, g);
        if (msg.cut) { editor.trigger('keyboard', 'editor.action.deleteLines', null); }
      }
    } else if (msg.type === 'insertText' && typeof msg.text === 'string') {
      focusQuietly(editor, g.input, document.activeElement);
      // 'paste', not 'type': pasted brackets must not auto-close and whole-line indent stays.
      editor.trigger('keyboard', 'paste', { text: msg.text });
    } else if (msg.type === 'key') {
      // Gboard keeps a composing region on the word at the caret. A model edit inside it leaves
      // Monaco drawing the stale composed word; blur+focus in one task commits it and keeps the IME up.
      // refocusing: that blur is not a focus change, and reporting it would drop the extra-keys bar.
      if (document.activeElement === g.input) { refocusing = true; g.input.blur(); g.input.focus(); refocusing = false; }
      applyKey(editor, msg.key, msg.mods, g.input, msg.text);
    } else if (msg.type === 'keyboard') {
      // The textarea keeps the focus; inputmode none stops a scroll or a focus call from raising the IME.
      groups.forEach(function (h) { if (h) { h.input.inputMode = msg.allowed ? '' : 'none'; } });
      // Refocus so the IME connection sees the new inputmode, then the app shows the keyboard.
      // passive: the keyboard is already up, only the inputmode has to follow.
      if (msg.allowed && !msg.passive) {
        refocusing = document.activeElement === g.input;
        g.input.blur(); g.input.focus();
        refocusing = false;
        post({ type: 'keyboardAllowed' }, g);
      }
    } else if (msg.type === 'modifiers') {
      modifiers = { held: msg.held === true, locked: msg.locked === true };
    } else if (msg.type === 'appChords') {
      appChords = msg.chords;
    } else if (msg.type === 'openOn') {
      openOn = msg.value;
    } else if (msg.type === 'diff') {
      openDiff(msg);
    } else if (msg.type === 'diffClose') {
      closeDiff();
    } else if (msg.type === 'applyEdits' && Array.isArray(msg.edits) && !msg.edits.length) {
      groups.forEach(function (h) { if (h) { flushBuffer(h); } });
      answer('flushed');
    } else if (msg.type === 'applyEdits' && Array.isArray(msg.edits) && typeof msg.edits[0].from === 'string') {
      answer(replaceShown(msg.edits, msg.saved === true) ? 'applied' : 'kept');
    } else if (msg.type === 'applyEdits' && Array.isArray(msg.edits)) {
      // One undo step; Monaco applies every edit against the text before the call.
      editor.pushUndoStop();
      editor.executeEdits('brcode-extension', msg.edits.map(function (edit) {
        return { range: monacoRange(edit.range), text: String(edit.text), forceMoveMarkers: true };
      }));
      editor.pushUndoStop();
    } else if (msg.type === 'setSelection' && msg.range) {
      var target = monacoRange(msg.range);
      editor.setSelection(target);
      if (msg.reveal) { editor.revealRangeInCenterIfOutsideViewport(target); }
    } else if (msg.type === 'decorations' && Array.isArray(msg.items)) {
      updateExtensionDecorations(g, msg.items);
    } else if (msg.type === 'theme' && msg.theme && msg.theme.colors) {
      // A Monaco theme is global: every editor on the page follows.
      theme = msg.theme;
      defineTheme();
      setThemeVariables(theme.colors);
    } else if (msg.type === 'breakpoints' && Array.isArray(msg.lines)) {
      updateBreakpointDecorations(g, msg.lines.filter(function (line) { return typeof line === 'number'; }));
    }
  }
  // The WebView got the Android focus back: report the editor that kept the DOM focus.
  window.addEventListener('focus', function () {
    groups.forEach(function (g) {
      if (g && g.input === document.activeElement) { post({ type: 'focus', focused: true }, g); }
    });
  });
  document.addEventListener('message', function (e) { onHost(e.data); });
  window.addEventListener('message', function (e) { onHost(e.data); });
  groupAt(0);
  post({ type: 'ready' });
});
</script>
</body>
</html>
`;

module.exports = {html, applyKey, saveAcked, focusQuietly, tapAction};

if (require.main === module) {
  if (!fs.existsSync(src)) {
    console.warn('monaco-editor min/vs missing; skip copy');
    process.exit(0);
  }
  fs.rmSync(path.dirname(dest), {recursive: true, force: true});
  copyDir(src, dest);
  fs.writeFileSync(path.join(path.dirname(dest), 'index.html'), html);
  fs.mkdirSync(path.dirname(codiconDest), {recursive: true});
  fs.copyFileSync(codiconSrc, codiconDest);
  fs.writeFileSync(path.join(path.dirname(codiconDest), 'seti.ttf'), require('./build-file-icons').setiFont());
  console.log('copied monaco assets and the codicon and seti fonts');
}
