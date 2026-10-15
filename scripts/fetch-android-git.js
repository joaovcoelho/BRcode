/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Places libgit.so (git built by scripts/build-android-git.sh) into jniLibs.
// Uses a local build when present, else the pinned GitHub release asset.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const GIT_VERSION = '2.56.0';
const SHA256 = {
  'arm64-v8a': 'a9ede4514c644727a472ae6360fb15f09c5e8069d806c17a5e0b1aeef4d5a976',
  'x86_64': '944652ba856fe7a63853e37a402cdcd5e422da901713ade9bdd3fa43170af929',
};
const NDK_VERSION = '27.1.12297006';

const root = path.join(__dirname, '..');
const localRoot = path.join(root, 'build', 'android-git', 'out');
const destRoot = path.join(root, 'android', 'app', 'src', 'main', 'jniLibs');

const REPO = 'joaovcoelho/BRcode';
const TAG = `android-git-${GIT_VERSION}`;
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

// `headers` go to the first hop only: the asset redirect is a pre-signed URL that rejects auth.
function download(url, dest, headers = {}) {
  return new Promise((resolve, reject) => {
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    https
      .get(url, {headers: {'User-Agent': 'brcode-fetch-android-git', ...headers}}, res => {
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
      'User-Agent': 'brcode-fetch-android-git',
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
  const name = `libgit-${abi}.so`;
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

async function fetchAbi(abi, readelf) {
  const dest = path.join(destRoot, abi, 'libgit.so');
  if (fs.existsSync(dest) && sha256(dest) === SHA256[abi]) {
    return;
  }
  const local = path.join(localRoot, abi, 'libgit.so');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-git-'));
  try {
    let candidate = local;
    if (fs.existsSync(local)) {
      console.log(`android git ${abi}: using local build ${path.relative(root, local)}`);
    } else {
      candidate = path.join(tmpDir, 'libgit.so');
      console.log(`fetch android git ${abi} (${GIT_VERSION})`);
      await downloadAsset(abi, candidate);
      const actual = sha256(candidate);
      if (actual !== SHA256[abi]) {
        throw Object.assign(new Error(`sha256 mismatch for ${abi}: expected ${SHA256[abi]}, got ${actual}`), {fatal: true});
      }
    }
    try {
      assertAligned(readelf, candidate);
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
    // Integrity failures stop the build; an unreachable release only warns, like fetch-android-node.
    console[err.fatal ? 'error' : 'warn'](`fetch-android-git: ${err instanceof Error ? err.message : err}`);
    process.exit(err.fatal ? 1 : 0);
  }
})();
