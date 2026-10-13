// Fetches the upstream Android Node build into jniLibs/<abi>/libnode.so.
// targetSdk >= 29 only lets an app exec files from nativeLibraryDir (W^X), so
// Node ships as a "native library" and is linked as filesDir/bin/node at runtime.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const VERSION = '24.21.0';
// Bumping VERSION means re-pinning both hashes: `sha256` is the release asset
// (matches the GitHub asset digest), `nodeSha256` the extracted binary.
const ASSETS = {
  'arm64-v8a': {
    tag: 'node-android-arm64-24',
    file: `node-android-arm64-${VERSION}.tar.xz`,
    sha256: '08ec25a88585932ce7f5ffe6ccc0d27606027f130de6d9318f3ea08d4654990e',
    nodeSha256: 'efde9d97d7034a17606084c32761aa07ebeaeff30c43551e0d7c2108d31cc70d',
  },
  'x86_64': {
    tag: 'node-android-x64-24',
    file: `node-android-x64-${VERSION}.tar.xz`,
    sha256: 'e202d9a9c3279f61e53dedbcb63df29785e3de845cd9f057fe418afdd9707b81',
    nodeSha256: '7d640e760577083b138220affabf6af666616e160807e14c634f266e10098f6e',
  },
};

const mainDir = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
const jniLibs = path.join(mainDir, 'jniLibs');
// Pre-jniLibs location: an exec'd copy from filesDir is denied by SELinux.
const staleAssets = path.join(mainDir, 'assets', 'node');

class Fatal extends Error {}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    https
      .get(url, {headers: {'User-Agent': 'brcode-fetch-android-node'}}, res => {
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

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function findNodeBinary(dir) {
  const found = [];
  const walk = current => {
    for (const name of fs.readdirSync(current)) {
      const next = path.join(current, name);
      const st = fs.statSync(next);
      if (st.isDirectory()) {
        walk(next);
      } else if (name === 'node' && st.size > 1_000_000) {
        found.push(next);
      }
    }
  };
  walk(dir);
  found.sort((a, b) => fs.statSync(b).size - fs.statSync(a).size);
  return found[0];
}

function findReadelf() {
  const host = process.platform === 'darwin' ? 'darwin-x86_64' : `${process.platform}-x86_64`;
  const tool = path.join('toolchains', 'llvm', 'prebuilt', host, 'bin', 'llvm-readelf');
  const ndks = [process.env.ANDROID_NDK_HOME, process.env.ANDROID_NDK_ROOT].filter(Boolean);
  const sdk =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(os.homedir(), 'Library', 'Android', 'sdk');
  const ndkDir = path.join(sdk, 'ndk');
  if (fs.existsSync(ndkDir)) {
    ndks.push(...fs.readdirSync(ndkDir).sort().reverse().map(v => path.join(ndkDir, v)));
  }
  return ndks.map(ndk => path.join(ndk, tool)).find(p => fs.existsSync(p));
}

// KTD3: a NEEDED libc++_shared.so would bind to React Native's copy in
// nativeLibraryDir, so it is fatal. 4 KB LOAD alignment cannot exec on 16 KB-page
// devices; upstream Node is 4 KB today, so it only warns (16 KB build is deferred).
function checkElf(abi, file) {
  const readelf = findReadelf();
  if (!readelf) {
    console.warn(`fetch-android-node: llvm-readelf not found (set ANDROID_NDK_HOME), ELF checks skipped for ${abi}`);
    return;
  }
  const run = flag => {
    const res = spawnSync(readelf, [flag, file], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
    if (res.status !== 0) {
      throw new Fatal(`llvm-readelf ${flag} failed for ${abi}: ${res.stderr}`);
    }
    return res.stdout;
  };
  const needed = [...run('-d').matchAll(/\(NEEDED\)\s+Shared library: \[(.+?)\]/g)].map(m => m[1]);
  console.log(`node ${abi} NEEDED: ${needed.join(', ')}`);
  if (needed.includes('libc++_shared.so')) {
    throw new Fatal(`${abi} libnode.so needs libc++_shared.so (conflicts with React Native's)`);
  }
  const aligns = run('-lW')
    .split('\n')
    .filter(line => /^\s*LOAD\s/.test(line))
    .map(line => parseInt(line.trim().split(/\s+/).pop(), 16));
  const min = Math.min(...aligns);
  console.log(`node ${abi} LOAD align: ${aligns.map(a => `0x${a.toString(16)}`).join(', ')}`);
  if (min < 16384) {
    console.warn(`fetch-android-node: WARN ${abi} libnode.so is ${min}-byte aligned; it will not exec on 16 KB-page devices`);
  }
}

async function fetchAbi(abi, spec) {
  const destDir = path.join(jniLibs, abi);
  const dest = path.join(destDir, 'libnode.so');
  if (fs.existsSync(dest)) {
    if (sha256(dest) === spec.nodeSha256) {
      checkElf(abi, dest);
      return;
    }
    // Never leave an unpinned binary behind if the re-download below fails.
    fs.rmSync(dest, {force: true});
  }
  const url = `https://github.com/Delusions6515/node-android-build/releases/download/${spec.tag}/${spec.file}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-node-'));
  try {
    const archive = path.join(tmpDir, spec.file);
    console.log(`fetch android node ${abi} (${spec.file})`);
    await download(url, archive);
    const got = sha256(archive);
    if (got !== spec.sha256) {
      throw new Fatal(`${spec.file} sha256 ${got} != pinned ${spec.sha256}`);
    }
    const extracted = path.join(tmpDir, 'out');
    fs.mkdirSync(extracted, {recursive: true});
    const tar = spawnSync('tar', ['-xJf', archive, '-C', extracted], {stdio: 'inherit'});
    if (tar.status !== 0) {
      throw new Error(`tar failed for ${spec.file}`);
    }
    const binary = findNodeBinary(extracted);
    if (!binary) {
      throw new Fatal(`no node binary in ${spec.file}`);
    }
    const binSha = sha256(binary);
    if (binSha !== spec.nodeSha256) {
      throw new Fatal(`${abi} node sha256 ${binSha} != pinned ${spec.nodeSha256}`);
    }
    checkElf(abi, binary);
    fs.mkdirSync(destDir, {recursive: true});
    fs.copyFileSync(binary, dest);
    fs.chmodSync(dest, 0o755);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
}

(async () => {
  fs.rmSync(staleAssets, {recursive: true, force: true});
  try {
    for (const [abi, spec] of Object.entries(ASSETS)) {
      await fetchAbi(abi, spec);
    }
  } catch (err) {
    console.error(`fetch-android-node: ${err instanceof Error ? err.message : err}`);
    // Offline/network trouble stays a warning so `npm run android` still builds
    // (the app falls back to "node execPath missing"); integrity failures do not.
    process.exit(err instanceof Fatal ? 1 : 0);
  }
})();
