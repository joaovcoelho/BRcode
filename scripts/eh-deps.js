/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The runtime packages of the extension host and the esbuild that bundles it, from
// scripts/eh-deps/. Nothing is ever installed inside vendor/vscode: its package manager and
// build scripts change between releases.

const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const DIR = path.join(__dirname, 'eh-deps');
const LOCK = path.join(DIR, 'package-lock.json');
const NODE_MODULES = path.join(DIR, 'node_modules');
const INSTALLED = path.join(NODE_MODULES, '.brcode-lock.json');

function isCurrent() {
  return fs.existsSync(INSTALLED) && fs.readFileSync(INSTALLED, 'utf8') === fs.readFileSync(LOCK, 'utf8');
}

function ensureEhDeps() {
  if (isCurrent()) {
    return;
  }
  // No package here needs its install script: esbuild ships its binary as an optional package.
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {cwd: DIR, stdio: ['ignore', 'ignore', 'inherit']});
  fs.copyFileSync(LOCK, INSTALLED);
}

function loadEsbuild() {
  ensureEhDeps();
  return require(path.join(NODE_MODULES, 'esbuild'));
}

/** Lockfile paths (`node_modules/a/node_modules/b`) of the packages that ship. */
function runtimePackages() {
  const {packages} = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
  // Optional packages for other platforms stay in the lockfile but are not installed.
  return Object.keys(packages).filter(key => key && !packages[key].dev && (!packages[key].optional || fs.existsSync(path.join(DIR, key))));
}

module.exports = {EH_DEPS: DIR, ensureEhDeps, loadEsbuild, runtimePackages};
