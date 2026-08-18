const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'node_modules', 'monaco-editor', 'min', 'vs');
const dest = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'monaco', 'vs');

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

if (!fs.existsSync(src)) {
  console.warn('monaco-editor min/vs missing; skip copy');
  process.exit(0);
}

fs.rmSync(path.dirname(dest), {recursive: true, force: true});
copyDir(src, dest);

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"/>
<style>
html,body,#ed{height:100%;margin:0;background:#1e1e1e;overflow:hidden}
/* ponytail: Monaco's 1x1 .inputarea is invisible to Android IME; cover the editor so typing works. Ceiling: composition/IME quirks on some OEM keyboards — upgrade: dedicated mobile input overlay. */
.monaco-editor textarea.inputarea{
  position:absolute!important;inset:0!important;width:100%!important;height:100%!important;
  opacity:0!important;font-size:16px!important;z-index:5!important;
}
</style>
</head>
<body>
<div id="ed"></div>
<script>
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
  var model = monaco.editor.createModel('', 'plaintext');
  var editor = monaco.editor.create(document.getElementById('ed'), {
    model: model,
    theme: 'vs-dark',
    automaticLayout: true,
    minimap: { enabled: false },
    fontSize: 12,
    lineHeight: 18,
    lineNumbers: 'on',
    mouseWheelZoom: false
  });
  function post(msg) {
    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }
  editor.onDidChangeModelContent(function () {
    post({ type: 'dirty', dirty: true });
  });
  editor.onDidChangeCursorPosition(function (e) {
    post({ type: 'cursor', line: e.position.lineNumber, column: e.position.column });
  });
  document.getElementById('ed').addEventListener('click', function () { editor.focus(); });
  function onHost(raw) {
    var msg = JSON.parse(raw);
    if (msg.type === 'load') {
      var lang = msg.language || 'plaintext';
      monaco.editor.setModelLanguage(model, lang);
      model.setValue(String(msg.text || ''));
      editor.focus();
      post({ type: 'dirty', dirty: false });
    } else if (msg.type === 'saveRequest') {
      post({ type: 'text', text: model.getValue() });
    } else if (msg.type === 'saveResult' && msg.ok) {
      post({ type: 'dirty', dirty: false });
    } else if (msg.type === 'find') {
      var action = editor.getAction('actions.find');
      if (action) { action.run(); }
    } else if (msg.type === 'replace') {
      var replace = editor.getAction('editor.action.startFindReplaceAction');
      if (replace) { replace.run(); }
    } else if (msg.type === 'goto' && msg.line > 0) {
      editor.setPosition({ lineNumber: msg.line, column: 1 });
      editor.revealLineInCenter(msg.line);
      editor.focus();
    } else if (msg.type === 'wrap') {
      editor.updateOptions({ wordWrap: msg.enabled ? 'on' : 'off' });
    } else if (msg.type === 'font' && msg.size) {
      editor.updateOptions({ fontSize: msg.size, lineHeight: Math.round(msg.size * 1.5) });
    }
  }
  document.addEventListener('message', function (e) { onHost(e.data); });
  window.addEventListener('message', function (e) { onHost(e.data); });
  post({ type: 'ready' });
});
</script>
</body>
</html>
`;

fs.writeFileSync(path.join(path.dirname(dest), 'index.html'), html);
console.log('copied monaco assets');
