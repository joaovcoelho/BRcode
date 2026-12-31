/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

const fs = require('fs');
const path = require('path');
const {ensureEhDeps, ensurePdfDeps} = require('./eh-deps');

// Before the workers start: they would otherwise install the same folder at the same time.
module.exports = async () => {
  if (fs.existsSync(path.join(__dirname, '../vendor/vscode/package.json'))) {
    ensureEhDeps();
    ensurePdfDeps();
  }
};
