/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Applies patches/*.patch to vendor sources in memory while esbuild bundles them, so the vendor
// submodule stays untouched. The build fails when a patch no longer applies (vendor pin moved).

const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');

const PATCH_DIR = path.join(__dirname, '..', 'patches');

/** Returns `source` with the patch applied. `relPath` is the file path inside vendor/vscode. */
function applyPatch(source, relPath, patchFile) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brpatch-'));
  try {
    const target = path.join(tmp, relPath);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.writeFileSync(target, source);
    execFileSync('git', ['apply', path.resolve(patchFile)], {cwd: tmp, stdio: 'pipe'});
    return fs.readFileSync(target, 'utf8');
  } catch (err) {
    const why = String(err.stderr || err.message).trim();
    throw new Error(`vendor patch ${path.basename(patchFile)} no longer applies to ${relPath}; rebase the patch on the new vendor pin.\n${why}`);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}

function patchedFiles(patchFile) {
  return [...fs.readFileSync(patchFile, 'utf8').matchAll(/^\+\+\+ b\/(.+)$/gm)].map(m => m[1]);
}

/** esbuild plugin: every file named by a patch in `patchDir` is patched when loaded. */
function vendorPatchPlugin(vendorRoot, patchDir = PATCH_DIR) {
  const patches = new Map();
  for (const name of fs.readdirSync(patchDir).filter(n => n.endsWith('.patch'))) {
    const patchFile = path.join(patchDir, name);
    for (const rel of patchedFiles(patchFile)) {
      patches.set(path.join(fs.realpathSync(vendorRoot), rel), {rel, patchFile});
    }
  }
  return {
    name: 'vendor-patches',
    setup(build) {
      build.onLoad({filter: /\.ts$/}, args => {
        const patch = patches.get(args.path);
        if (!patch) {
          return undefined;
        }
        return {contents: applyPatch(fs.readFileSync(args.path, 'utf8'), patch.rel, patch.patchFile), loader: 'ts'};
      });
    },
  };
}

module.exports = {applyPatch, vendorPatchPlugin};
