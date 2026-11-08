/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Bundles VS Code's own markdownRenderer (marked + DOMPurify) for the markdown WebView.
// Also writes renderer.css next to it: VS Code's markdown.css + highlight.css.
// usage: node scripts/build-markdown.js [--out <file>]
// esbuild comes from vendor build/ (installed by vendor npm ci), as in build-eh.js.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT, 'android/app/src/main/assets/markdown/renderer.js');

function build(outfile = DEFAULT_OUT) {
  const esbuild = require(path.join(ROOT, 'vendor', 'vscode', 'build', 'node_modules', 'esbuild'));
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
  const media = path.join(ROOT, 'vendor', 'vscode', 'extensions', 'markdown-language-features', 'media');
  const css = ['markdown.css', 'highlight.css'].map(f => fs.readFileSync(path.join(media, f), 'utf8')).join('\n');
  fs.writeFileSync(path.join(path.dirname(outfile), 'renderer.css'), css);
  console.log(`[build-markdown] ${outfile}: ${(fs.statSync(outfile).size / 1024).toFixed(0)} KB`);
}

if (require.main === module) {
  const i = process.argv.indexOf('--out');
  build(i === -1 ? undefined : path.resolve(process.argv[i + 1]));
}

module.exports = {build};
