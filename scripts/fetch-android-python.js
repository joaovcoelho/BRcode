/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Fetches official CPython for Android (python.org, PSF license) and stages it:
// - shared libs -> jniLibs/<abi>/ (dlopen'd from nativeLibraryDir via LD_LIBRARY_PATH)
// - a Py_BytesMain launcher built with the NDK -> jniLibs/<abi>/libpython3_exec.so
//   (W^X: only nativeLibraryDir is exec'able; filesDir/bin/python3 links to it)
// - stdlib -> assets/python/stdlib.zip (pure Python, shared) + python-<abi>.zip
//   (lib-dynload + sysconfigdata), entries under lib/python3.14/, unzipped into
//   filesDir/python (PYTHONHOME) by ExecSupport.kt.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const VERSION = '3.14.8';
const PY = 'python3.14';
// Bump TRIM when the staged layout or the trim list changes: the app re-extracts on a new stamp.
const TRIM = 1;
const STAMP = `${VERSION}-${TRIM}`;
const ASSETS = {
  'arm64-v8a': {triple: 'aarch64-linux-android', sha256: '11324313957da3736f44e90257304d288864321a4dd376ed0cc35a54eacf9a33'},
  'x86_64': {triple: 'x86_64-linux-android', sha256: '58eb3b2d76ef57e076985a0a6b093cf08906d65ea4ab78cccc6d894d4250c972'},
};
const LIBS = ['libpython3.14.so', 'libpython3.so', 'libssl_python.so', 'libcrypto_python.so', 'libsqlite3_python.so'];
const LAUNCHER = 'libpython3_exec.so';
// pip comes from the stdlib's ensurepip wheel: ExecSupport.installPip unzips it into the user
// site-packages at first launch. Only pure-Python packages work; native wheels need cp314 Android builds.
// Relative to lib/python3.14. Tests, GUI toolkits without a display, and build-only files.
const STDLIB_DROP = ['test', 'idlelib', 'tkinter', 'turtledemo', 'turtle.py', 'curses', 'lib-dynload', 'build-details.json'];
const DYNLOAD_DROP = /^(_test|_xxtestfuzz|xxlimited|xxsubtype|_ctypes_test)/;

const root = path.join(__dirname, '..');
const cacheDir = path.join(root, 'build', 'android-python');
const mainDir = path.join(root, 'android', 'app', 'src', 'main');
const jniLibs = path.join(mainDir, 'jniLibs');
const assetDir = path.join(mainDir, 'assets', 'python');
const stampFile = path.join(assetDir, 'stamp');

class Fatal extends Error {}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    https
      .get(url, {headers: {'User-Agent': 'brcode-fetch-android-python'}}, res => {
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
    throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} ... failed (${res.error ? res.error.message : res.status})`);
  }
}

function findClang() {
  const gradle = fs.readFileSync(path.join(root, 'android', 'build.gradle'), 'utf8');
  const ndkVersion = (gradle.match(/ndkVersion\s*=\s*"([^"]+)"/) || [])[1];
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'Library', 'Android', 'sdk');
  const host = process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
  const ndks = [process.env.ANDROID_NDK_HOME, process.env.ANDROID_NDK_ROOT, ndkVersion && path.join(sdk, 'ndk', ndkVersion)];
  return ndks
    .filter(Boolean)
    .map(ndk => path.join(ndk, 'toolchains', 'llvm', 'prebuilt', host, 'bin', 'clang'))
    .find(p => fs.existsSync(p));
}

async function tarball(abi, spec) {
  const file = `python-${VERSION}-${spec.triple}.tar.gz`;
  const dest = path.join(cacheDir, file);
  if (!fs.existsSync(dest) || sha256(dest) !== spec.sha256) {
    fs.mkdirSync(cacheDir, {recursive: true});
    console.log(`fetch android python ${abi} (${file})`);
    await download(`https://www.python.org/ftp/python/${VERSION}/${file}`, dest);
    const got = sha256(dest);
    if (got !== spec.sha256) {
      fs.rmSync(dest, {force: true});
      throw new Fatal(`${file} sha256 ${got} != pinned ${spec.sha256}`);
    }
  }
  return dest;
}

function stageAbi(abi, spec, prefix, clang, tmp) {
  const lib = path.join(prefix, 'lib');
  const destDir = path.join(jniLibs, abi);
  fs.mkdirSync(destDir, {recursive: true});
  for (const name of LIBS) {
    fs.copyFileSync(path.join(lib, name), path.join(destDir, name));
  }
  const src = path.join(tmp, 'launcher.c');
  // Py_BytesMain sets sys.executable from argv[0], so _android_support leaves stdio on the PTY.
  fs.writeFileSync(src, '#include <Python.h>\nint main(int argc, char **argv) { return Py_BytesMain(argc, argv); }\n');
  // prettier-ignore
  run(clang, [
    `--target=${spec.triple}24`, '-O2', '-fPIE', '-pie',
    '-I', path.join(prefix, 'include', PY), src,
    '-L', lib, '-lpython3.14',
    '-Wl,-z,max-page-size=16384', '-Wl,-rpath,$ORIGIN',
    '-o', path.join(destDir, LAUNCHER),
  ]);
  // lib-dynload and sysconfigdata carry the triple in their names; the rest is ABI-independent.
  const std = path.join(lib, PY);
  const perAbi = ['lib-dynload', ...fs.readdirSync(std).filter(n => n.startsWith('_sysconfig') && n.includes(spec.triple))];
  for (const name of fs.readdirSync(path.join(std, 'lib-dynload'))) {
    if (DYNLOAD_DROP.test(name)) {
      fs.rmSync(path.join(std, 'lib-dynload', name));
    }
  }
  const zip = path.join(assetDir, `python-${abi}.zip`);
  fs.rmSync(zip, {force: true});
  run('zip', ['-qrX', zip, ...perAbi.map(n => `lib/${PY}/${n}`)], {cwd: prefix});
  return prefix;
}

function stageStdlib(prefix) {
  const std = path.join(prefix, 'lib', PY);
  for (const name of [...STDLIB_DROP, ...fs.readdirSync(std).filter(n => n.startsWith('config-') || n.startsWith('_sysconfig'))]) {
    fs.rmSync(path.join(std, name), {recursive: true, force: true});
  }
  const zip = path.join(assetDir, 'stdlib.zip');
  fs.rmSync(zip, {force: true});
  run('zip', ['-qrX', zip, `lib/${PY}`, '-x', '*/__pycache__/*', '*.pyc'], {cwd: prefix});
}

function staged() {
  const libs = Object.keys(ASSETS).every(abi =>
    [...LIBS, LAUNCHER].every(name => fs.existsSync(path.join(jniLibs, abi, name))),
  );
  return libs && fs.existsSync(stampFile) && fs.readFileSync(stampFile, 'utf8').trim() === STAMP;
}

(async () => {
  if (staged()) {
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-python-'));
  try {
    const clang = findClang();
    if (!clang) {
      throw new Error('NDK clang not found (install the NDK from android/build.gradle or set ANDROID_NDK_HOME)');
    }
    fs.rmSync(assetDir, {recursive: true, force: true});
    fs.mkdirSync(assetDir, {recursive: true});
    let prefix;
    for (const [abi, spec] of Object.entries(ASSETS)) {
      const archive = await tarball(abi, spec);
      const out = path.join(tmp, abi);
      fs.mkdirSync(out);
      run('tar', ['-xzf', archive, '-C', out, './prefix/include', './prefix/lib']);
      prefix = stageAbi(abi, spec, path.join(out, 'prefix'), clang, tmp);
    }
    stageStdlib(prefix);
    fs.writeFileSync(stampFile, `${STAMP}\n`);
    console.log(`android python ${VERSION} staged`);
  } catch (err) {
    console.error(`fetch-android-python: ${err instanceof Error ? err.message : err}`);
    // Like fetch-android-node: offline stays a warning (Run reports python3 not found); integrity does not.
    process.exit(err instanceof Fatal ? 1 : 0);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
})();
