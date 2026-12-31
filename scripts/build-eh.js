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
//   <out>/extensions/pdf-preview (VS Code's built-in PDF preview, scripts/build-pdf.js)
//
// usage: node scripts/build-eh.js [--out <dir>] [--minify] [--android]
//   default --out is build/eh
//   --android also writes android/app/src/main/assets/eh/{dist.zip,stamp}; the app unzips it
//   to filesDir/eh/dist when the stamp changes (KTD25). Node cannot read APK assets.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {execFileSync} = require('child_process');
const {isBuiltin} = require('module');
const {EH_DEPS, loadEsbuild, runtimePackages} = require('./eh-deps');
const {vendorPatchPlugin} = require('./vendor-patches');
const {build: buildPdfPreview} = require('./build-pdf');

const ROOT = path.resolve(__dirname, '..');
const VENDOR = path.join(ROOT, 'vendor', 'vscode');
const SHIMS = path.join(__dirname, 'eh-shims');
const ANDROID_ASSETS = path.join(ROOT, 'android/app/src/main/assets/eh');

const ENTRY_FILES = [
  'bootstrap-fork',
  'vs/workbench/api/node/extensionHostProcess',
];

// Packages the bundle names and the app does not ship.
const OMITTED = [
  /^@vscode\/native-watchdog$/, // only loaded when initData.parentPid != 0 (we send 0)
  /^@vscode\/windows-/, // win32 only
  /^electron$/, // desktop only
  /^kerberos$/, // native; only for Negotiate proxy auth
  /^@vscode\/ripgrep-universal$/, // 55 MB of desktop rg binaries; search needs a bionic rg
  /^@github\/copilot/, // referenced by version string only
];

const ESBUILD_OPTIONS = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  logLevel: 'warning',
  tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
};

function arg(name) {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function bundleHost(out, minify) {
  const {metafile} = await loadEsbuild().build({
    ...ESBUILD_OPTIONS,
    minify,
    packages: 'external',
    entryPoints: Object.fromEntries(ENTRY_FILES.map(f => [f, path.join(VENDOR, 'src', `${f}.ts`)])),
    outdir: path.join(out, 'out'),
    absWorkingDir: ROOT,
    metafile: true,
  });
  const lazy = Object.keys(metafile.inputs).flatMap(f => lazyPackages(fs.readFileSync(path.resolve(ROOT, f), 'utf8')));
  const imported = Object.values(metafile.outputs).flatMap(o => o.imports.filter(i => i.external).map(i => i.path));
  assertPackagesShipped([...imported, ...lazy]);
}

/** Packages loaded by string, which esbuild does not record as imports. */
function lazyPackages(source) {
  const code = source.replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '');
  return [...code.matchAll(/\b(?:importAMDNodeModule(?:<.*?>(?=\())?|require)\(\s*['"]([^'"./][^'"]*)['"]/g)].map(m => m[1]);
}

function assertPackagesShipped(imports) {
  const shipped = new Set(runtimePackages().map(key => key.split('node_modules/').pop()));
  for (const scope of fs.readdirSync(SHIMS)) {
    fs.readdirSync(path.join(SHIMS, scope)).forEach(name => shipped.add(`${scope}/${name}`));
  }
  const names = imports.filter(i => !isBuiltin(i)).map(i => i.split('/').slice(0, i.startsWith('@') ? 2 : 1).join('/'));
  const missing = [...new Set(names)].filter(name => !shipped.has(name) && !OMITTED.some(o => o.test(name)));
  if (missing.length) {
    throw new Error(`build-eh: the extension host loads packages the app does not ship: ${missing.join(', ')}. Add them to scripts/eh-deps/package.json or to OMITTED.`);
  }
}

function writeManifests(out) {
  const vendorPkg = JSON.parse(fs.readFileSync(path.join(VENDOR, 'package.json'), 'utf8'));
  // "type": "module" is load-bearing: the bundles are ESM.
  const pkg = {name: 'brcode-eh', version: vendorPkg.version, private: true, type: 'module'};
  fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  fs.copyFileSync(path.join(VENDOR, 'product.json'), path.join(out, 'product.json'));
}

function copyNodeModules(out) {
  const packages = runtimePackages();
  for (const key of packages) {
    const dir = path.join(EH_DEPS, key);
    fs.cpSync(dir, path.join(out, key), {
      recursive: true,
      // nested node_modules are packages of their own in the lockfile
      filter: src => !path.relative(dir, src).split(path.sep).includes('node_modules'),
    });
  }
  return packages.length;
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
// host bundled from the same pin.
async function bundleSidecar(out, minify) {
  await loadEsbuild().build({
    ...ESBUILD_OPTIONS,
    minify,
    plugins: [vendorPatchPlugin(VENDOR)],
    // Packages vendor code in the sidecar imports (vscode-regexpp): nothing is installed in vendor/vscode.
    nodePaths: [path.join(EH_DEPS, 'node_modules')],
    entryPoints: [path.join(ROOT, 'src/sidecar/main.ts')],
    outfile: path.join(out, 'sidecar.js'),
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
  fs.rmSync(out, {recursive: true, force: true});
  fs.mkdirSync(out, {recursive: true});
  await bundleHost(out, minify);
  writeManifests(out);
  const count = copyNodeModules(out);
  injectShims(out);
  await bundleSidecar(out, minify);
  await buildPdfPreview(path.join(out, 'extensions', 'pdf-preview'));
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

module.exports = {assertNoNativeAddons, assertPackagesShipped, assertVendorPin, lazyPackages};
