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

test('the renderer bundle is built and exposes brcodeRender', () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brmd-')), 'renderer.js');
  build(out);
  expect(fs.readFileSync(out, 'utf8')).toContain('brcodeRender');
});
