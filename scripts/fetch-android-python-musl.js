/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// full flavor: the default `python` is a musl CPython (python-build-standalone, Astral, MPL-2.0), so
// pip installs PyPI musllinux wheels unchanged (PyPI has almost no Android wheels). Stages:
// - the interpreter -> src/full/jniLibs/arm64-v8a/libpython3.13_musl.so (W^X: exec'd from
//   nativeLibraryDir). Its PT_INTERP is rewritten to filesDir/bin/ld-musl-aarch64.so.1, the symlink to
//   the loader from scripts/build-musl.sh; `packaging` reads PT_INTERP to pick musllinux wheels.
// - stdlib (lib/python3.13, pip included) -> src/full/assets/python-musl/python-musl-<abi>.zip,
//   unzipped into filesDir/python, the PYTHONHOME it shares with the bionic 3.14 (stdlib paths are
//   versioned, so the two never collide).
// - the musl runtime libraries from build-musl.sh (zlib, libstdc++, libgcc_s) -> the same zip, lib/.
// Needs patchelf on PATH (`pip install patchelf`) and scripts/build-musl.sh run first.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const VERSION = '3.13.17';
const RELEASE = '20261021';
const PY = 'python3.13';
// Bump TRIM when the staged layout or the trim list changes: the app re-extracts on a new stamp.
const TRIM = 2;
const STAMP = `${VERSION}+${RELEASE}-${TRIM}`;
// ponytail: arm64 only, like the loader (see build-musl.sh).
const ASSETS = {
  'arm64-v8a': {
    arch: 'aarch64',
    sha256: '5af630e7e458af4675ea9a39b220b80baed17bc7a3e22b0fc97115a54fa0e96e',
  },
};
const INTERP_DIR = '/data/data/com.brcode.app/files/bin';
const LAUNCHER = 'libpython3.13_musl.so';
const RUNTIME_LIBS = ['libz.so.1', 'libstdc++.so.6', 'libgcc_s.so.1'];
// Relative to lib/python3.13. Tests, GUI toolkits without a display, and build-only files.
const STDLIB_DROP = ['test', 'idlelib', 'tkinter', 'turtledemo', 'turtle.py', 'lib-dynload/_tkinter.cpython-313-aarch64-linux-musl.so'];

const root = path.join(__dirname, '..');
const cacheDir = path.join(root, 'build', 'android-python-musl');
const fullDir = path.join(root, 'android', 'app', 'src', 'full');
const jniLibs = path.join(fullDir, 'jniLibs');
const assetDir = path.join(fullDir, 'assets', 'python-musl');
const stampFile = path.join(assetDir, 'stamp');

class Fatal extends Error {}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    https
      .get(url, {headers: {'User-Agent': 'brcode-fetch-android-python-musl'}}, res => {
        if (res.statusCode != null && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          out.close();
          fs.rmSync(tmp, {force: true});
          download(res.headers.location, dest).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          out.close();
          fs.rmSync(tmp, {force: true});
          reject(new Error(`${url} -> ${res.statusCode}`));
          return;
        }
        res.pipe(out);
        out.on('finish', () => {
          out.close();
          fs.renameSync(tmp, dest);
          resolve();
        });
      })
      .on('error', err => {
        out.close();
        fs.rmSync(tmp, {force: true});
        reject(err);
      });
  });
}

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {stdio: 'inherit', ...opts});
  if (res.status !== 0) {
    throw new Fatal(`${cmd} ${args.slice(0, 3).join(' ')} ... failed (${res.error ? res.error.message : res.status})`);
  }
}

async function tarball(abi, spec) {
  const file = `cpython-${VERSION}+${RELEASE}-${spec.arch}-unknown-linux-musl-install_only_stripped.tar.gz`;
  const dest = path.join(cacheDir, file);
  if (!fs.existsSync(dest) || sha256(dest) !== spec.sha256) {
    fs.mkdirSync(cacheDir, {recursive: true});
    console.log(`fetch musl python ${abi} (${file})`);
    await download(`https://github.com/astral-sh/python-build-standalone/releases/download/${RELEASE}/${encodeURIComponent(file)}`, dest);
    const got = sha256(dest);
    if (got !== spec.sha256) {
      fs.rmSync(dest, {force: true});
      throw new Fatal(`${file} sha256 ${got} != pinned ${spec.sha256}`);
    }
  }
  return dest;
}

function stageAbi(abi, spec, prefix) {
  const muslOut = path.join(root, 'build', 'android-musl', 'out', abi);
  if (!RUNTIME_LIBS.every(name => fs.existsSync(path.join(muslOut, name))) || !fs.existsSync(path.join(jniLibs, abi, 'libld-musl.so'))) {
    throw new Fatal(`run scripts/build-musl.sh first (no musl loader or runtime libraries for ${abi})`);
  }
  const destDir = path.join(jniLibs, abi);
  const launcher = path.join(destDir, LAUNCHER);
  fs.copyFileSync(path.join(prefix, 'bin', PY), launcher);
  run('patchelf', ['--set-interpreter', `${INTERP_DIR}/ld-musl-${spec.arch}.so.1`, '--remove-rpath', launcher]);
  const lib = path.join(prefix, 'lib');
  for (const name of STDLIB_DROP) {
    fs.rmSync(path.join(lib, PY, name), {recursive: true, force: true});
  }
  for (const name of fs.readdirSync(path.join(lib, PY)).filter(n => n.startsWith('config-'))) {
    fs.rmSync(path.join(lib, PY, name), {recursive: true, force: true});
  }
  for (const name of RUNTIME_LIBS) {
    fs.copyFileSync(path.join(muslOut, name), path.join(lib, name));
  }
  const zip = path.join(assetDir, `python-musl-${abi}.zip`);
  fs.rmSync(zip, {force: true});
  run('zip', ['-qrX', zip, `lib/${PY}`, ...RUNTIME_LIBS.map(name => `lib/${name}`), '-x', '*/__pycache__/*', '*.pyc'], {cwd: prefix});
}

function staged() {
  const files = Object.keys(ASSETS).every(
    abi => fs.existsSync(path.join(jniLibs, abi, LAUNCHER)) && fs.existsSync(path.join(assetDir, `python-musl-${abi}.zip`)),
  );
  return files && fs.existsSync(stampFile) && fs.readFileSync(stampFile, 'utf8').trim() === STAMP;
}

(async () => {
  if (staged()) {
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-python-musl-'));
  try {
    fs.rmSync(assetDir, {recursive: true, force: true});
    fs.mkdirSync(assetDir, {recursive: true});
    for (const [abi, spec] of Object.entries(ASSETS)) {
      const archive = await tarball(abi, spec);
      const out = path.join(tmp, abi);
      fs.mkdirSync(out);
      run('tar', ['-xzf', archive, '-C', out, 'python/bin', 'python/lib']);
      stageAbi(abi, spec, path.join(out, 'python'));
    }
    fs.writeFileSync(stampFile, `${STAMP}\n`);
    console.log(`musl python ${VERSION} staged`);
  } catch (err) {
    console.error(`fetch-android-python-musl: ${err instanceof Error ? err.message : err}`);
    // Like fetch-android-python: offline stays a warning (python falls back to the bionic 3.14); integrity does not.
    process.exit(err instanceof Fatal ? 1 : 0);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
})();
