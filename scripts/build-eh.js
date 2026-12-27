/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Builds the vendor Extension Host (U13, KTD8) and assembles a reh-style layout:
//   <out>/package.json, <out>/product.json, <out>/out/{bootstrap-fork.js,
//   vs/workbench/api/node/extensionHostProcess.js}, <out>/node_modules (JS only),
//   <out>/sidecar.js (src/sidecar bundled against vendor src, KTD19),
//   <out>/eh-preload.cjs (KTD18 platform preload)
//   <out>/eh-caller.cjs (tags quick input titles with the calling extension id)
//
// usage: node scripts/build-eh.js [--out <dir>] [--skip-install] [--minify] [--android]
//   default --out is build/eh
//   --android also writes android/app/src/main/assets/eh/{dist.zip,stamp}; the app unzips it
//   to filesDir/eh/dist when the stamp changes (KTD25). Node cannot read APK assets.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {execFileSync} = require('child_process');
const {vendorPatchPlugin} = require('./vendor-patches');

const ROOT = path.resolve(__dirname, '..');
const VENDOR = path.join(ROOT, 'vendor', 'vscode');
const REMOTE_NM = path.join(VENDOR, 'remote', 'node_modules');
const SHIMS = path.join(__dirname, 'eh-shims');
const BUNDLE_DIR = path.join(VENDOR, 'out-brcode-eh'); // gitignored by vendor's /out*/
const ANDROID_ASSETS = path.join(ROOT, 'android/app/src/main/assets/eh');

const ENTRY_FILES = [
  'bootstrap-fork.js',
  'vs/workbench/api/node/extensionHostProcess.js',
];

// Bare imports of bootstrap-fork.js + extensionHostProcess.js that must work on Android.
// Left out on purpose:
//   @vscode/native-watchdog   only loaded when initData.parentPid != 0 (we send 0)
//   @vscode/windows-*         win32 only
//   kerberos                  native; only for Negotiate proxy auth
//   @vscode/ripgrep-universal 55 MB of desktop rg binaries; search needs a bionic rg
//   @github/copilot*          referenced by version string only
const RUNTIME_DEPS = [
  'minimist', // static import
  'vscode-regexpp', // static import
  '@vscode/proxy-agent', // static import
  'http-proxy-agent',
  'https-proxy-agent',
  '@vscode/iconv-lite-umd',
  'jschardet',
  // @vscode/spdlog comes from scripts/eh-shims via injectShims()
];

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

function run(cmd, args, cwd) {
  console.log(`[build-eh] ${cmd} ${args.join(' ')}  (in ${path.relative(ROOT, cwd) || '.'})`);
  execFileSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_SKIP_BINARY_DOWNLOAD: '1',
      PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
      VSCODE_SKIP_NODE_VERSION_CHECK: '1',
    },
  });
}

function installVendor() {
  run('npm', ['ci'], VENDOR);
}

function bundleVendor(minify) {
  const args = ['build/next/index.ts', 'bundle', '--target', 'server', '--out', path.basename(BUNDLE_DIR)];
  if (minify) {
    args.push('--minify');
  }
  run(process.execPath, args, VENDOR);
}

function copyEntries(out) {
  for (const f of ENTRY_FILES) {
    fs.mkdirSync(path.dirname(path.join(out, 'out', f)), {recursive: true});
    fs.copyFileSync(path.join(BUNDLE_DIR, f), path.join(out, 'out', f));
  }
}

function writeManifests(out) {
  const vendorPkg = JSON.parse(fs.readFileSync(path.join(VENDOR, 'package.json'), 'utf8'));
  // "type": "module" is load-bearing: the bundles are ESM.
  const pkg = {name: 'brcode-eh', version: vendorPkg.version, private: true, type: 'module'};
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  fs.copyFileSync(path.join(VENDOR, 'product.json'), path.join(out, 'product.json'));
}

// Node resolution: walk up from `fromDir` through node_modules folders inside remote/.
function resolvePackage(name, fromDir) {
  for (let dir = fromDir; dir.startsWith(REMOTE_NM); dir = path.dirname(dir)) {
    const candidate = path.join(dir, path.basename(dir) === 'node_modules' ? '' : 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) {
      return candidate;
    }
  }
  return undefined;
}

// Copies RUNTIME_DEPS and their dependency closure, keeping remote/'s nesting.
function copyNodeModules(out) {
  const seen = new Set();
  const queue = RUNTIME_DEPS.map(name => ({name, from: REMOTE_NM, optional: false}));
  while (queue.length) {
    const {name, from, optional} = queue.shift();
    const dir = resolvePackage(name, from);
    if (!dir) {
      if (optional) {
        continue;
      }
      throw new Error(`build-eh: ${name} not found from ${from}; did vendor npm ci run?`);
    }
    if (seen.has(dir)) {
      continue;
    }
    seen.add(dir);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const dep of Object.keys(pkg.dependencies || {})) {
      queue.push({name: dep, from: dir, optional: false});
    }
    for (const dep of Object.keys(pkg.optionalDependencies || {})) {
      queue.push({name: dep, from: dir, optional: true});
    }
  }
  for (const dir of seen) {
    const dest = path.join(out, 'node_modules', path.relative(REMOTE_NM, dir));
    fs.cpSync(dir, dest, {
      recursive: true,
      // nested node_modules are copied as their own closure entries
      filter: src => src === dir || !path.relative(dir, src).split(path.sep).includes('node_modules'),
    });
  }
  return seen.size;
}

// KTD8: replace native addons with the JS packages under scripts/eh-shims/.
function injectShims(out) {
  for (const scope of fs.readdirSync(SHIMS)) {
    const names = scope.startsWith('@') ? fs.readdirSync(path.join(SHIMS, scope)).map(n => `${scope}/${n}`) : [scope];
    for (const name of names) {
      const dest = path.join(out, 'node_modules', name);
      fs.rmSync(dest, {recursive: true, force: true});
      fs.cpSync(path.join(SHIMS, name), dest, {recursive: true});
    }
  }
}

// KTD19: one esbuild pass over src/sidecar against vendor src, so the RPC proxy ids match the
// host bundled from the same pin. esbuild comes from vendor build/ (installed by vendor npm ci).
async function bundleSidecar(out, minify) {
  const esbuild = require(path.join(VENDOR, 'build', 'node_modules', 'esbuild'));
  await esbuild.build({
    plugins: [vendorPatchPlugin(VENDOR)],
    entryPoints: [path.join(ROOT, 'src/sidecar/main.ts')],
    outfile: path.join(out, 'sidecar.js'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    minify,
    logLevel: 'warning',
    tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
  });
  fs.copyFileSync(path.join(__dirname, 'eh-preload.cjs'), path.join(out, 'eh-preload.cjs'));
  fs.copyFileSync(path.join(__dirname, 'eh-caller.cjs'), path.join(out, 'eh-caller.cjs'));
}

function contentStamp(dir) {
  const hash = crypto.createHash('sha256');
  for (const f of listFiles(dir).sort()) {
    hash.update(path.relative(dir, f)).update('\0').update(fs.readFileSync(f));
  }
  return hash.digest('hex').slice(0, 16);
}

function writeAndroidAssets(out) {
  fs.rmSync(ANDROID_ASSETS, {recursive: true, force: true});
  fs.mkdirSync(ANDROID_ASSETS, {recursive: true});
  execFileSync('zip', ['-qrX', path.join(ANDROID_ASSETS, 'dist.zip'), '.'], {cwd: out, stdio: 'inherit'});
  fs.writeFileSync(path.join(ANDROID_ASSETS, 'stamp'), contentStamp(out) + '\n');
  console.log(`[build-eh] ${ANDROID_ASSETS}: dist.zip ${sizeMB(ANDROID_ASSETS)}`);
}

function listFiles(dir) {
  return fs.readdirSync(dir, {recursive: true, withFileTypes: true})
    .filter(e => e.isFile())
    .map(e => path.join(e.parentPath, e.name));
}

function assertNoNativeAddons(out) {
  const addons = listFiles(out).filter(f => f.endsWith('.node'));
  if (addons.length) {
    throw new Error(`build-eh: native addons left in ${out}:\n  ${addons.join('\n  ')}`);
  }
}

function sizeMB(dir) {
  const bytes = listFiles(dir).reduce((n, f) => n + fs.statSync(f).size, 0);
  return (bytes / 1048576).toFixed(1) + ' MB';
}

/** The sidecar speaks the protocol of one vendor pin, and esbuild does not type-check it. */
function assertVendorPin(vendorVersion, versionSource) {
  const pin = /VSCODE_VERSION = '([^']+)'/.exec(versionSource)?.[1];
  if (vendorVersion !== pin) {
    throw new Error(`build-eh: vendor/vscode is ${vendorVersion} but src/host/version.ts expects ${pin}; merge main or check out the pinned vendor.`);
  }
}

async function main() {
  assertVendorPin(
    JSON.parse(fs.readFileSync(path.join(VENDOR, 'package.json'), 'utf8')).version,
    fs.readFileSync(path.join(ROOT, 'src/host/version.ts'), 'utf8'),
  );
  const out = path.resolve(arg('--out') ?? path.join(ROOT, 'build/eh'));
  const minify = process.argv.includes('--minify');
  if (!process.argv.includes('--skip-install')) {
    installVendor();
  }
  bundleVendor(minify);

  fs.rmSync(out, {recursive: true, force: true});
  fs.mkdirSync(out, {recursive: true});
  copyEntries(out);
  writeManifests(out);
  const count = copyNodeModules(out);
  injectShims(out);
  await bundleSidecar(out, minify);
  assertNoNativeAddons(out);

  console.log(`[build-eh] ${out}: out/ ${sizeMB(path.join(out, 'out'))}, node_modules ${sizeMB(path.join(out, 'node_modules'))} (${count} packages), total ${sizeMB(out)}`);
  if (process.argv.includes('--android')) {
    writeAndroidAssets(out);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = {assertNoNativeAddons, assertVendorPin};
