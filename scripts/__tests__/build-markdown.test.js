/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const {build} = require('../build-markdown');

const ESBUILD = path.resolve(__dirname, '../../vendor/vscode/build/node_modules/esbuild');
const HAVE_ESBUILD = fs.existsSync(ESBUILD);
if (!HAVE_ESBUILD && process.env.BRCODE_REQUIRE_EH === '1') {
  throw new Error(`BRCODE_REQUIRE_EH=1 but ${ESBUILD} is absent (run vendor npm ci)`);
}

(HAVE_ESBUILD ? test : test.skip)('the renderer bundle is built and exposes brcodeRender', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brmd-')), 'renderer.js');
  build(out);
  expect(fs.readFileSync(out, 'utf8')).toContain('brcodeRender');
  const css = fs.readFileSync(path.join(path.dirname(out), 'renderer.css'), 'utf8');
  expect(css).toContain('.hljs-emphasis');
  // VS Code's webview default styles come first, so markdown.css can rely on them.
  expect(css.indexOf('@layer vscode-default')).toBeLessThan(css.indexOf('.hljs-emphasis'));
  expect(css).toContain('color: var(--vscode-editor-foreground)');
});
