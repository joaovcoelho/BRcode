/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Builds VS Code's built-in extensions/pdf-preview from the vendor source into the extension host bundle.
// The one change: pdf.js's legacy build, with polyfills, so it runs on an older Android System WebView.
// The vendor's own esbuild scripts need the vendor's node_modules, which are never installed.
// usage: node scripts/build-pdf.js --out <dir>

const fs = require('fs');
const path = require('path');
const {ensurePdfDeps, loadEsbuild} = require('./eh-deps');
const POLYFILLS = require('./pdf-polyfills');

const VENDOR_EXT = path.join(__dirname, '..', 'vendor', 'vscode', 'extensions', 'pdf-preview');
// Go to Section opens VS Code's Go to Symbol, which BRcode does not have.
const LEFT_OUT = 'pdfPreview.goToSection';

/** The files pdf.js loads while it runs: the lists of the vendor's esbuild.webview.mts. */
function vendorAssets() {
  const script = fs.readFileSync(path.join(VENDOR_EXT, 'esbuild.webview.mts'), 'utf8');
  const cMaps = [.../const cMaps = \[([^\]]*)\]/.exec(script)?.[1].matchAll(/'([^']+)'/g) ?? []].map(m => `cmaps/${m[1]}.bcmap`);
  const named = [...script.matchAll(/'((?:cmaps|standard_fonts)\/[A-Z][\w.]*)'/g)].map(m => m[1]);
  if (!cMaps.length || !named.length) {
    throw new Error('[build-pdf] the file lists of the vendor esbuild.webview.mts changed: read copyPdfJsFiles again');
  }
  return [...cMaps, ...named];
}

function manifest() {
  const pkg = JSON.parse(fs.readFileSync(path.join(VENDOR_EXT, 'package.json'), 'utf8'));
  const keep = list => list.filter(row => row.command !== LEFT_OUT);
  pkg.contributes.commands = keep(pkg.contributes.commands);
  pkg.contributes.menus = Object.fromEntries(Object.entries(pkg.contributes.menus).map(([menu, rows]) => [menu, keep(rows)]));
  return pkg;
}

const legacyPdfJs = pdfjs => ({
  name: 'pdfjs-legacy',
  setup(build) {
    build.onResolve({filter: /^pdfjs-dist(\/|$)/}, args => ({
      path: path.join(pdfjs, 'legacy', args.path === 'pdfjs-dist' ? 'build/pdf.mjs' : args.path.slice('pdfjs-dist/'.length)),
    }));
  },
});

async function build(out) {
  const pdfjs = ensurePdfDeps();
  const esbuild = loadEsbuild();
  fs.rmSync(out, {recursive: true, force: true});
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(manifest(), null, 2) + '\n');
  fs.copyFileSync(path.join(VENDOR_EXT, 'package.nls.json'), path.join(out, 'package.nls.json'));
  const common = {bundle: true, logLevel: 'warning', tsconfigRaw: {}};
  await esbuild.build({
    ...common,
    entryPoints: [path.join(VENDOR_EXT, 'src', 'extension.ts')],
    outfile: path.join(out, 'out', 'extension.js'),
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['vscode'],
  });
  const preview = path.join(out, 'preview-out');
  await esbuild.build({
    ...common,
    entryPoints: {index: path.join(VENDOR_EXT, 'preview-src', 'index.ts')},
    outdir: preview,
    platform: 'browser',
    format: 'esm',
    target: 'chrome100',
    minify: true,
    external: ['*.gif', '*.png', '*.svg'],
    banner: {js: POLYFILLS},
    plugins: [legacyPdfJs(pdfjs)],
  });
  const copy = (from, to) => fs.cpSync(path.join(pdfjs, from), path.join(preview, to), {recursive: true});
  for (const file of vendorAssets()) {
    copy(file, `pdfjs/${file}`);
  }
  for (const file of fs.readdirSync(path.join(pdfjs, 'web/images')).filter(n => n.startsWith('annotation-') || n === 'loading-icon.gif')) {
    copy(`web/images/${file}`, `images/${file}`);
  }
  fs.writeFileSync(path.join(preview, 'pdfjs', 'pdf.worker.min.mjs'), POLYFILLS + fs.readFileSync(path.join(pdfjs, 'legacy/build/pdf.worker.min.mjs'), 'utf8'));
}

if (require.main === module) {
  const i = process.argv.indexOf('--out');
  build(path.resolve(process.argv[i + 1])).catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = {build};
