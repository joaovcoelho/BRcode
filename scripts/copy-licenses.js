// U5: copies NOTICE.txt and the license texts into the APK assets (assets/licenses/), with an index page the app shows.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, 'android', 'app', 'src', 'main', 'assets', 'licenses');

const FILES = [
  ['NOTICE.txt', 'NOTICE.txt', 'Third-party notices'],
  ['LICENSE', 'BRcode-BSL-1.1.txt', 'BRcode (Business Source License 1.1)'],
  ['vendor/vscode/LICENSE.txt', 'vscode-MIT.txt', 'Visual Studio Code (MIT)'],
  ['vendor/vscode/extensions/theme-seti/ThirdPartyNotices.txt', 'seti-ui-MIT.txt', 'Seti UI file icons (MIT)'],
  ['node_modules/monaco-editor/LICENSE', 'monaco-editor-MIT.txt', 'Monaco Editor (MIT)'],
  ['node_modules/react-native/LICENSE', 'react-native-MIT.txt', 'React Native (MIT)'],
  ['licenses/node-24.21.0-LICENSE.txt', 'node-24.21.0-LICENSE.txt', 'Node.js 24.21.0 and its bundled dependencies'],
  ['licenses/GPL-2.0.txt', 'GPL-2.0.txt', 'GNU General Public License 2.0 (git)'],
  ['licenses/GPL-3.0.txt', 'GPL-3.0.txt', 'GNU General Public License 3.0 (bash)'],
  ['licenses/cpython-3.13-LICENSE.txt', 'cpython-3.13-LICENSE.txt', 'CPython 3.13 and its bundled components (full build)'],
  ['licenses/musl-1.2.6-COPYRIGHT.txt', 'musl-1.2.6-COPYRIGHT.txt', 'musl 1.2.6 (MIT)'],
  ['licenses/jq-1.8.2-COPYING.txt', 'jq-1.8.2-COPYING.txt', 'jq 1.8.2 (MIT, with decNumber and strptime terms)'],
  ['licenses/openssh-10.7p2-LICENCE.txt', 'openssh-10.7p2-LICENCE.txt', 'OpenSSH 10.7p2 (BSD and freer)'],
  ['licenses/oniguruma-COPYING.txt', 'oniguruma-COPYING.txt', 'Oniguruma (BSD-2-Clause, in jq)'],
  ['licenses/zlib-1.3.2-LICENSE.txt', 'zlib-1.3.2-LICENSE.txt', 'zlib 1.3.2 (full build)'],
  ['licenses/MPL-2.0.txt', 'MPL-2.0.txt', 'Mozilla Public License 2.0 (CA certificates; full build)'],
  ['licenses/GCC-RLE-3.1.txt', 'GCC-RLE-3.1.txt', 'GCC Runtime Library Exception 3.1 (libstdc++, libgcc_s; full build)'],
  ['licenses/pdfjs-6.4.299-components.txt', 'pdfjs-6.4.299-components.txt', 'pdf.js 6.4.299 parts (CMaps, Foxit fonts, core-js)'],
  [
    'node_modules/typescript/LICENSE.txt',
    'Apache-2.0.txt',
    'Apache License 2.0 (Termux terminal-emulator and others in NOTICE)',
  ],
];

const esc = s =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const escText = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const page = (title, text) =>
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:var(--bg);color:var(--fg);font:14px sans-serif;margin:0;padding:12px 16px}a.back{display:inline-block;color:var(--link);padding:12px 0;font-size:16px;text-decoration:none}pre{white-space:pre-wrap;word-wrap:break-word;font:13px/1.5 monospace;margin:8px 0 24px}</style></head><body><a class="back" href="index.html">Back to the list</a><h3>' +
  escText(title) +
  '</h3><pre>' +
  escText(text) +
  '</pre><a class="back" href="index.html">Back to the list</a></body></html>';

fs.mkdirSync(out, {recursive: true});
let copied = 0;
let links = '';
for (const [rel, dest, title] of FILES) {
  const src = path.join(root, rel);
  if (!fs.existsSync(src)) {
    console.error('copy-licenses: missing ' + src);
    process.exitCode = 1;
    continue;
  }
  fs.copyFileSync(src, path.join(out, dest));
  const html = dest.replace(/\.txt$/, '') + '.html';
  fs.writeFileSync(path.join(out, html), page(title, fs.readFileSync(src, 'utf8')));
  links += '<a href="' + html + '">' + esc(title) + '</a>';
  copied++;
}

fs.writeFileSync(
  path.join(out, 'index.html'),
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{background:var(--bg);color:var(--fg);font:14px sans-serif;margin:16px}a{display:block;color:var(--link);padding:14px 12px;margin:8px 0;border:1px solid var(--border);border-radius:4px;background:var(--card);text-decoration:none}</style></head><body><h3>Open-source licenses</h3>' +
    links +
    '</body></html>',
);
console.log('copy-licenses: ' + copied + ' files -> ' + out);
