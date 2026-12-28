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

const {loadEsbuild} = require('../eh-deps');
const HAVE_VENDOR = fs.existsSync(path.resolve(__dirname, '../../vendor/vscode/package.json'));
if (!HAVE_VENDOR && process.env.BRCODE_REQUIRE_EH === '1') {
  throw new Error('BRCODE_REQUIRE_EH=1 but vendor/vscode is absent (run git submodule update --init)');
}

(HAVE_VENDOR ? test : test.skip)('the renderer bundle is built and exposes brcodeRender', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brmd-')), 'renderer.js');
  build(out);
  const script = fs.readFileSync(out, 'utf8');
  expect(script).toContain('brcodeRender');
  expect(script).toContain('brcodePreview');
  expect(script).not.toContain('length>1e5');
  const css = fs.readFileSync(path.join(path.dirname(out), 'renderer.css'), 'utf8');
  expect(css).toContain('.hljs-emphasis');
  // VS Code's webview default styles come first, so markdown.css can rely on them.
  expect(css.indexOf('@layer vscode-default')).toBeLessThan(css.indexOf('.hljs-emphasis'));
  expect(css).toContain('color: var(--vscode-editor-foreground)');
});
