/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Bundles VS Code's own markdownRenderer (marked + DOMPurify) for the markdown WebView.
// Also writes renderer.css next to it: VS Code's webview default styles + markdown.css + highlight.css.
// usage: node scripts/build-markdown.js [--out <file>]
// esbuild comes from scripts/eh-deps, as in build-eh.js.

const fs = require('fs');
const path = require('path');
const {loadEsbuild} = require('./eh-deps');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT, 'android/app/src/main/assets/markdown/renderer.js');

const TEXT_LIMIT = 'length>1e5';

// The base styles VS Code's webview host puts in every webview (colour, font, links, code); markdown.css relies on them.
function webviewDefaultStyles() {
  const html = fs.readFileSync(path.join(ROOT, 'vendor/vscode/src/vs/workbench/contrib/webview/browser/pre/index.html'), 'utf8');
  const m = /defaultStyles\.textContent = `([\s\S]*?)`;/.exec(html);
  if (!m) {
    throw new Error('[build-markdown] webview default styles not found in vendor pre/index.html');
  }
  return m[1];
}

function build(outfile = DEFAULT_OUT) {
  const esbuild = loadEsbuild();
  esbuild.buildSync({
    entryPoints: [path.join(ROOT, 'src/markdown/entry.ts')],
    outfile,
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome100',
    minify: true,
    logLevel: 'warning',
    tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
  });
  // VS Code cuts a text at 100,000 characters to keep its window alive; here the page draws in its own process
  // and a changelog is often longer. 2 MiB is the largest file BRcode opens.
  const script = fs.readFileSync(outfile, 'utf8');
  if (script.split(TEXT_LIMIT).length !== 2) {
    throw new Error('[build-markdown] the text limit of markdownRenderer.ts changed: read preprocessMarkdownString again');
  }
  fs.writeFileSync(outfile, script.replace(TEXT_LIMIT, 'length>2097152'));
  const media = path.join(ROOT, 'vendor', 'vscode', 'extensions', 'markdown-language-features', 'media');
  const css = ['markdown.css', 'highlight.css'].map(f => fs.readFileSync(path.join(media, f), 'utf8')).join('\n');
  fs.writeFileSync(path.join(path.dirname(outfile), 'renderer.css'), `${webviewDefaultStyles()}\n${css}`);
  console.log(`[build-markdown] ${outfile}: ${(fs.statSync(outfile).size / 1024).toFixed(0)} KB`);
}

if (require.main === module) {
  const i = process.argv.indexOf('--out');
  build(i === -1 ? undefined : path.resolve(process.argv[i + 1]));
}

module.exports = {build, webviewDefaultStyles};
