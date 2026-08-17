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
<style>html,body,#ed{height:100%;margin:0;background:#1e1e1e;overflow:hidden}</style>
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
    mouseWheelZoom: false
  });
  function post(msg) {
    window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(msg));
  }
  editor.onDidChangeModelContent(function () {
    post({ type: 'dirty', dirty: true });
  });
  document.getElementById('ed').addEventListener('click', function () { editor.focus(); });
  function onHost(raw) {
    var msg = JSON.parse(raw);
    if (msg.type === 'load') {
      model.setValue(String(msg.text || ''));
      editor.focus();
      post({ type: 'dirty', dirty: false });
    } else if (msg.type === 'saveRequest') {
      post({ type: 'text', text: model.getValue() });
    } else if (msg.type === 'saveResult' && msg.ok) {
      post({ type: 'dirty', dirty: false });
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
