/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** @jest-environment node */
const fs = require('fs');
const os = require('os');
const path = require('path');
const {build, DEFAULT_OUT} = require('../build-search');

const HAVE_VENDOR = fs.existsSync(path.resolve(__dirname, '../../vendor/vscode/package.json'));

(HAVE_VENDOR ? test : test.skip)('the checked-in search code is what VS Code gives', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brsearch-gen-')), 'vscodeSearch.js');
  build(out);
  expect(fs.readFileSync(out, 'utf8')).toBe(fs.readFileSync(DEFAULT_OUT, 'utf8'));
  const {searchGlobs} = require(DEFAULT_OUT);
  expect(searchGlobs('*.ts, *.tsx')).toEqual(['**/*.ts/**', '**/*.ts', '**/*.tsx/**', '**/*.tsx']);
  expect(searchGlobs('src/App.tsx')).toEqual(['**/src/App.tsx/**', '**/src/App.tsx']);
  expect(searchGlobs('./src')).toEqual(['src', 'src/**']);
});

test('it loads in an engine like React Native, where navigator has no userAgent and process no versions', () => {
  const module = {exports: {}};
  const sandbox = {module, exports: module.exports, navigator: {product: 'ReactNative'}, process: {env: {}}, performance: {now: () => 0}, setTimeout, clearTimeout, queueMicrotask, console};
  require('vm').runInNewContext(fs.readFileSync(DEFAULT_OUT, 'utf8'), sandbox);
  expect([...module.exports.searchGlobs('*.go')]).toEqual(['**/*.go/**', '**/*.go']);
});
