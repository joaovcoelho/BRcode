/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Prepares an upgrade of vendor/vscode and prints what needs a decision. It never edits handler
// code and never commits.
// usage: node scripts/upgrade-vscode.js <tag>

const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync, spawnSync} = require('child_process');
const {OUT: SURFACE, PROTOCOL, surfaceOf} = require('./vscode-surface');

const ROOT = path.resolve(__dirname, '..');
const VENDOR = path.join(ROOT, 'vendor/vscode');
const EH_DEPS = path.join(__dirname, 'eh-deps');
const PATCHES = path.join(ROOT, 'patches');

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], {encoding: 'utf8'}).trim();
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');

/** Why this checkout must not be upgraded, or undefined. */
function blocker({status, vendorStatus, vendor, otherVendors}) {
  if (status) {
    return `the worktree has uncommitted changes:\n${status}`;
  }
  if (vendorStatus) {
    return `vendor/vscode has local edits, which would be bundled unnoticed:\n${vendorStatus}`;
  }
  const user = Object.keys(otherVendors).find(worktree => otherVendors[worktree] === vendor);
  return user && `vendor/vscode is shared with ${user}; give this worktree its own checkout first`;
}

function readState() {
  const worktrees = [...git(ROOT, 'worktree', 'list', '--porcelain').matchAll(/^worktree (.+)$/gm)].map(m => m[1]);
  const vendorOf = dir => (fs.existsSync(path.join(dir, 'vendor/vscode')) ? fs.realpathSync(path.join(dir, 'vendor/vscode')) : undefined);
  const others = worktrees.filter(dir => fs.existsSync(dir) && fs.realpathSync(dir) !== fs.realpathSync(ROOT));
  return {
    status: git(ROOT, 'status', '--porcelain', '--untracked-files=no'),
    vendorStatus: git(VENDOR, 'status', '--porcelain', '--untracked-files=no'),
    vendor: fs.realpathSync(VENDOR),
    otherVendors: Object.fromEntries(others.map(dir => [dir, vendorOf(dir)])),
  };
}

/** `Context.$method` entries that are new, or whose empty answer changed. */
function surfaceChanges(before, after) {
  return Object.entries(after).flatMap(([context, methods]) =>
    Object.keys(methods).filter(m => before[context]?.[m] !== methods[m]).map(m => `${context}.${m}`));
}

/** name -> versions locked by VS Code's `remote` lockfile (npm or pnpm). */
function lockedVersions(remote) {
  const versions = new Map();
  const add = (name, version) => versions.set(name, [...new Set([...(versions.get(name) ?? []), version])]);
  const npmLock = path.join(remote, 'package-lock.json');
  if (fs.existsSync(npmLock)) {
    Object.entries(readJson(npmLock).packages).filter(([key]) => key).forEach(([key, p]) => add(key.split('node_modules/').pop(), p.version));
  } else {
    const lock = fs.readFileSync(path.join(remote, 'pnpm-lock.yaml'), 'utf8');
    for (const [, name, version] of lock.matchAll(/^ {2}'?((?:@[^/\s]+\/)?[^@\s'(]+)@([^:'(\s]+)/gm)) {
      add(name, version);
    }
  }
  return versions;
}

/** Raises scripts/eh-deps to the versions VS Code locks. Overrides pin the transitive ones. */
function updateEhDeps() {
  const file = path.join(EH_DEPS, 'package.json');
  const locked = lockedVersions(path.join(VENDOR, 'remote'));
  const build = readJson(path.join(VENDOR, 'build/package.json'));
  const pkg = readJson(file);
  const ranges = readJson(path.join(VENDOR, 'remote/package.json')).dependencies;
  for (const name of Object.keys(pkg.dependencies)) {
    // Several locked versions: the direct one satisfies the range's own version prefix.
    const versions = locked.get(name) ?? [];
    const major = ranges[name]?.replace(/^[^\d]*/, '').split('.')[0];
    pkg.dependencies[name] = versions.find(v => v.split('.')[0] === major) ?? pkg.dependencies[name];
  }
  pkg.devDependencies.esbuild = {...build.dependencies, ...build.devDependencies}.esbuild;
  delete pkg.overrides;
  // Resolved in a scratch folder: a failed install must not leave the build without a lockfile.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-eh-deps-'));
  const lock = path.join(scratch, 'package-lock.json');
  const install = () => {
    writeJson(path.join(scratch, 'package.json'), pkg);
    fs.rmSync(lock, {force: true});
    execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], {cwd: scratch, stdio: 'pipe'});
  };
  install();
  const {packages} = readJson(lock);
  const drifted = Object.entries(packages)
    .filter(([key, p]) => key && !p.dev)
    .map(([key, p]) => [key.split('node_modules/').pop(), p.version])
    .filter(([name, version]) => locked.get(name)?.length === 1 && locked.get(name)[0] !== version && !pkg.dependencies[name]);
  if (drifted.length) {
    pkg.overrides = Object.fromEntries(drifted.map(([name]) => [name, locked.get(name)[0]]));
    install();
  }
  writeJson(file, pkg);
  fs.copyFileSync(lock, path.join(EH_DEPS, 'package-lock.json'));
  fs.rmSync(scratch, {recursive: true, force: true});
}

function replaceVersion(relPath, from, to) {
  const file = path.join(ROOT, relPath);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(from, to));
}

function failingPatches() {
  return fs.readdirSync(PATCHES).filter(n => n.endsWith('.patch')).filter(n => spawnSync('git', ['-C', VENDOR, 'apply', '--check', path.join(PATCHES, n)]).status !== 0);
}

function check(title, command, args, env = {}) {
  console.log(`[upgrade] ${title}`);
  const result = spawnSync(command, args, {cwd: ROOT, encoding: 'utf8', env: {...process.env, ...env}});
  return {title, ok: result.status === 0, text: `${result.stdout}${result.stderr}`.trim()};
}

function main(tag) {
  if (!/^\d+\.\d+\.\d+$/.test(tag ?? '')) {
    throw new Error('usage: node scripts/upgrade-vscode.js <tag>, for example 1.151.1');
  }
  const reason = blocker(readState());
  if (reason) {
    throw new Error(`upgrade-vscode: ${reason}`);
  }
  git(VENDOR, 'fetch', '--depth', '1', 'origin', 'tag', tag, '--no-tags'); // an unknown tag stops here, before any edit
  const before = {main: readJson(SURFACE), ext: surfaceOf(PROTOCOL, undefined, 'ExtHostContext')};

  const previous = git(VENDOR, 'rev-parse', 'HEAD');
  console.log(`[upgrade] nothing is committed. To undo: git restore --staged --worktree . && git -C vendor/vscode checkout --detach ${previous}`);
  git(VENDOR, 'checkout', '--detach', tag);
  git(ROOT, 'update-index', '--cacheinfo', `160000,${git(VENDOR, 'rev-parse', 'HEAD')},vendor/vscode`);
  replaceVersion('src/host/version.ts', /VSCODE_VERSION = '[^']+'/, `VSCODE_VERSION = '${tag}'`);
  replaceVersion('NOTICE.txt', /Visual Studio Code [\d.]+ extension host/, `Visual Studio Code ${tag} extension host`);
  updateEhDeps();
  const after = {main: surfaceOf(PROTOCOL), ext: surfaceOf(PROTOCOL, undefined, 'ExtHostContext')};
  writeJson(SURFACE, after.main);

  const node = process.execPath;
  const checks = [
    check('theme colours', node, ['scripts/build-themes.js']),
    check('file icons', node, ['scripts/build-file-icons.js']),
    check('sidecar typecheck', node, ['scripts/typecheck-sidecar.js']),
    check('extension host build', node, ['scripts/build-eh.js']),
    check('markdown renderer build', node, ['scripts/build-markdown.js', '--out', path.join(ROOT, 'build/upgrade-markdown/renderer.js')]),
    check('sidecar, theme and script tests', node, [require.resolve('jest/bin/jest'), '--silent', 'src/sidecar', 'src/host/__tests__/themes', 'src/ui/__tests__/treeValues', 'scripts'], {BRCODE_REQUIRE_EH: '1'}),
  ];
  const section = (title, lines) => console.log(`\n## ${title} (${lines.length})\n${lines.map(l => `- ${l}`).join('\n')}`);
  console.log(`\n# VS Code ${tag}`);
  checks.forEach(c => console.log(`- ${c.ok ? 'pass' : 'FAIL'}: ${c.title}`));
  checks.filter(c => !c.ok).forEach(c => console.log(`\n## ${c.title}\n${c.text}`));
  section('Patches that no longer apply', failingPatches());
  section('MainThread methods now answered by the fallback, or with a new empty value', surfaceChanges(before.main, after.main));
  section('New ExtHost methods BRcode may have to call', surfaceChanges(before.ext, after.ext));
  return checks.every(c => c.ok);
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv[2]) ? 0 : 1;
  } catch (err) {
    console.error(err.message);
    process.exitCode = 2;
  }
}

module.exports = {blocker, lockedVersions, surfaceChanges};
