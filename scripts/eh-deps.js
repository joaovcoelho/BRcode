/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The runtime packages of the extension host and the esbuild that bundles it, from
// scripts/eh-deps/, and pdf.js from scripts/pdf-deps/. Nothing is ever installed inside vendor/vscode: its package manager and
// build scripts change between releases.

const fs = require('fs');
const path = require('path');
const {execFileSync} = require('child_process');

const DIR = path.join(__dirname, 'eh-deps');
const LOCK = path.join(DIR, 'package-lock.json');
const NODE_MODULES = path.join(DIR, 'node_modules');
const PDF_DIR = path.join(__dirname, 'pdf-deps');

function ensureDeps(dir, extra = []) {
  const lock = path.join(dir, 'package-lock.json');
  const installed = path.join(dir, 'node_modules', '.brcode-lock.json');
  if (fs.existsSync(installed) && fs.readFileSync(installed, 'utf8') === fs.readFileSync(lock, 'utf8')) {
    return;
  }
  // No package here needs its install script: esbuild ships its binary as an optional package.
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', ...extra], {cwd: dir, stdio: ['ignore', 'ignore', 'inherit']});
  fs.copyFileSync(lock, installed);
}

const ensureEhDeps = () => ensureDeps(DIR);

/** pdf.js for the built-in PDF preview. Its only optional package is a native canvas for Node, which a page never loads. */
function ensurePdfDeps() {
  ensureDeps(PDF_DIR, ['--omit=optional']);
  return path.join(PDF_DIR, 'node_modules', 'pdfjs-dist');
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

module.exports = {EH_DEPS: DIR, ensureEhDeps, ensurePdfDeps, loadEsbuild, runtimePackages};
