/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Places libnode.so (Node built from the official source by scripts/build-android-node.sh)
// into jniLibs. Uses a local build when present, else the pinned GitHub release asset.
// targetSdk >= 29 only lets an app exec files from nativeLibraryDir (W^X), so Node ships
// as a "native library" and is linked as filesDir/bin/node at runtime.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const NODE_VERSION = '24.21.0';
// arm64-v8a only: phones are arm64; x86_64 (PC emulators) was dropped 2026-10-20.
// The sha256 of the libnode.so built by scripts/build-android-node.sh and published in that release.
const SHA256 = {
  'arm64-v8a': '908428266bb2166693ed70b3cbe1d3ffd2977e87f0ffc8196b98b3a678d8d6aa',
};
const NDK_VERSION = '27.1.12297006';

const root = path.join(__dirname, '..');
const localRoot = path.join(root, 'build', 'android-node', 'out');
const destRoot = path.join(root, 'android', 'app', 'src', 'main', 'jniLibs');

const REPO = 'joaovcoelho/BRcode';
const TAG = `android-node-${NODE_VERSION}`;
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

// `headers` go to the first hop only: the asset redirect is a pre-signed URL that rejects auth.
function download(url, dest, headers = {}) {
  return new Promise((resolve, reject) => {
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    https
      .get(url, {headers: {'User-Agent': 'brcode-fetch-android-node', ...headers}}, res => {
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

function getJson(url) {
  return new Promise((resolve, reject) => {
    const headers = {
      'User-Agent': 'brcode-fetch-android-node',
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${TOKEN}`,
    };
    https
      .get(url, {headers}, res => {
        let body = '';
        res.on('data', chunk => (body += chunk));
        res.on('end', () =>
          res.statusCode === 200 ? resolve(JSON.parse(body)) : reject(new Error(`${url} -> ${res.statusCode}`)),
        );
      })
      .on('error', reject);
  });
}

// The release sits on a private repo until it goes public: with a token, go through the API.
async function downloadAsset(abi, dest) {
  const name = `libnode-${abi}.so`;
  if (!TOKEN) {
    return download(`https://github.com/${REPO}/releases/download/${TAG}/${name}`, dest);
  }
  const release = await getJson(`https://api.github.com/repos/${REPO}/releases/tags/${TAG}`);
  const asset = (release.assets || []).find(a => a.name === name);
  if (!asset) {
    throw new Error(`${TAG} has no asset ${name}`);
  }
  return download(asset.url, dest, {Accept: 'application/octet-stream', Authorization: `Bearer ${TOKEN}`});
}

const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function findReadelf() {
  const hosts = process.platform === 'darwin' ? ['darwin-x86_64'] : ['linux-x86_64'];
  const sdks = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(os.homedir(), 'Library', 'Android', 'sdk')];
  const ndks = [process.env.ANDROID_NDK_HOME, ...sdks.filter(Boolean).map(sdk => path.join(sdk, 'ndk', NDK_VERSION))];
  for (const ndk of ndks.filter(Boolean)) {
    for (const host of hosts) {
      const bin = path.join(ndk, 'toolchains', 'llvm', 'prebuilt', host, 'bin', 'llvm-readelf');
      if (fs.existsSync(bin)) {
        return bin;
      }
    }
  }
  return spawnSync('llvm-readelf', ['--version']).status === 0 ? 'llvm-readelf' : null;
}

// KTD3: every LOAD segment must be 16 KB aligned or Android 15+ 16 KB devices reject it.
function assertAligned(readelf, file) {
  const res = spawnSync(readelf, ['-lW', file], {encoding: 'utf8'});
  if (res.status !== 0) {
    throw new Error(`llvm-readelf failed on ${file}: ${res.stderr}`);
  }
  const loads = res.stdout.split('\n').filter(line => /^\s*LOAD\s/.test(line));
  const bad = loads.filter(line => parseInt(line.trim().split(/\s+/).pop(), 16) < 0x4000);
  if (loads.length === 0 || bad.length > 0) {
    throw new Error(`${file} is not 16 KB aligned:\n${bad.join('\n') || res.stdout}`);
  }
}

// KTD3: a NEEDED libc++_shared.so would bind to React Native's copy in nativeLibraryDir.
function assertNoSharedLibcxx(readelf, file) {
  const res = spawnSync(readelf, ['-d', file], {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024});
  if (res.status !== 0 || /\[libc\+\+_shared\.so\]/.test(res.stdout)) {
    throw new Error(`${file} needs libc++_shared.so (conflicts with React Native's) or is unreadable`);
  }
}

async function fetchAbi(abi, readelf) {
  const dest = path.join(destRoot, abi, 'libnode.so');
  if (fs.existsSync(dest) && sha256(dest) === SHA256[abi]) {
    return;
  }
  // Never leave an unpinned binary behind (e.g. the retired third-party build).
  fs.rmSync(dest, {force: true});
  const local = path.join(localRoot, abi, 'libnode.so');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-node-'));
  try {
    let candidate = local;
    if (fs.existsSync(local)) {
      console.log(`android node ${abi}: using local build ${path.relative(root, local)}`);
    } else {
      if (!SHA256[abi]) {
        throw new Error(`no pinned android-node-${NODE_VERSION} build yet for ${abi}; run scripts/build-android-node.sh`);
      }
      candidate = path.join(tmpDir, 'libnode.so');
      console.log(`fetch android node ${abi} (${NODE_VERSION})`);
      await downloadAsset(abi, candidate);
      const actual = sha256(candidate);
      if (actual !== SHA256[abi]) {
        throw Object.assign(new Error(`sha256 mismatch for ${abi}: expected ${SHA256[abi]}, got ${actual}`), {fatal: true});
      }
    }
    try {
      assertAligned(readelf, candidate);
      assertNoSharedLibcxx(readelf, candidate);
    } catch (err) {
      throw Object.assign(err, {fatal: true});
    }
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.copyFileSync(candidate, dest);
    fs.chmodSync(dest, 0o755);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
}

(async () => {
  try {
    const readelf = findReadelf();
    if (!readelf) {
      throw Object.assign(new Error(`llvm-readelf not found (install NDK ${NDK_VERSION} or set ANDROID_NDK_HOME)`), {fatal: true});
    }
    for (const abi of Object.keys(SHA256)) {
      await fetchAbi(abi, readelf);
    }
  } catch (err) {
    // Integrity failures stop the build; an unreachable release only warns (the app then
    // reports "node execPath missing").
    console[err.fatal ? 'error' : 'warn'](`fetch-android-node: ${err instanceof Error ? err.message : err}`);
    process.exit(err.fatal ? 1 : 0);
  }
})();
