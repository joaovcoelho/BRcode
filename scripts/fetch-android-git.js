/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Places libgit.so (git built by scripts/build-android-git.sh), libbash.so, the curl command and libjq.so
// (scripts/build-android-jq.sh) and the OpenSSH client (scripts/build-android-openssh.sh) into jniLibs.
// Uses a local build when present, else the pinned GitHub release asset. ANDROID_OPENSSH_OUT names
// another out/ folder of an OpenSSH build (one made in a different checkout).
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const GIT_VERSION = '2.56.0';
// git with HTTPS (static OpenSSL + curl, scripts/build-android-curl.sh), arm64-v8a only.
const SHA256 = {
  'arm64-v8a': 'c5f6434ebcda5bfeef0cdb14308c4d482f893cd7d203e50d54b951a1c40b52a2',
};
const NDK_VERSION = '27.1.12297006';

const root = path.join(__dirname, '..');
const destRoot = path.join(root, 'android', 'app', 'src', 'main', 'jniLibs');

const openssh = (lib, sha) => ({lib, tag: 'android-openssh-10.7p2',
  local: process.env.ANDROID_OPENSSH_OUT || path.join(root, 'build', 'android-openssh', 'out'),
  build: 'scripts/build-android-openssh.sh', sha256: {'arm64-v8a': sha}});

const ARTIFACTS = [
  {lib: 'git', tag: `android-git-${GIT_VERSION}-2`, local: path.join(root, 'build', 'android-git', 'out'), sha256: SHA256},
  {lib: 'git-remote-http', tag: `android-git-${GIT_VERSION}-2`, local: path.join(root, 'build', 'android-git', 'out'),
   sha256: {'arm64-v8a': '9f79f9defde8a40d215d4fe1237d570dad9a2655108d992627cc477eede639ce'}},
  {lib: 'bash', tag: 'android-bash-5.3.020-2', local: path.join(root, 'build', 'android-bash', 'out'),
   sha256: {'arm64-v8a': '9e4e42089a6da8b29e57b75d86eea609782f54aa1f2617104dc95eeda8c53188'}},
  {lib: 'curl_exec', tag: 'android-curl-8.23.0', local: path.join(root, 'build', 'android-curl', 'out'),
   sha256: {'arm64-v8a': 'e654423f5e42c4344a0cdb801cc98940b2e8cc2d8dcc5ae6f92ace3788d1dd2c'}},
  {lib: 'jq', tag: 'android-jq-1.8.2', local: path.join(root, 'build', 'android-jq', 'out'), build: 'bash scripts/build-android-jq.sh',
   sha256: {'arm64-v8a': 'a3e9cd4a587ab237676d0409759a222cfb415e46eaed7cbe3413f53ee5e2d9d6', 'x86_64': '1c12abfec14e124a78cc08b2d6bca760b6bfab18c506750e0f712c91d210b75f'}},
  openssh('ssh_exec', 'f0aa31810285ae112cef93fee32aed6bdb6db7d7f936a0bd4a406de6f3e647de'),
  openssh('ssh_keygen_exec', '22b0feb46a90f8f2a19f1986507bf45501dd29e81591dd9a4d9e05f5d415cab2'),
  openssh('ssh_agent_exec', '62f3810e4a8f1e112e301fc86b9cdeb8aaad307c30960b4b315e5309f8059927'),
  openssh('ssh_add_exec', 'f891c6db7552d3001971c8c6e796d2fece5998b74948b1a3bab18874fd29f0c0'),
  openssh('scp_exec', '05745aaa585d9a82dc3fff4b63f567d1e10f333aafc7c5321e7a113129e68290'),
  openssh('sftp_exec', 'fedb05b97fdfb4681560a24bc50dcb6ff57431f1ea501701743ef6048335893d'),
];

const REPO = 'joaovcoelho/BRcode';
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
async function downloadAsset({lib, tag}, abi, dest) {
  const name = `lib${lib}-${abi}.so`;
  if (!TOKEN) {
    return download(`https://github.com/${REPO}/releases/download/${tag}/${name}`, dest);
  }
  const release = await getJson(`https://api.github.com/repos/${REPO}/releases/tags/${tag}`);
  const asset = (release.assets || []).find(a => a.name === name);
  if (!asset) {
    throw new Error(`${tag} has no asset ${name}`);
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

async function fetchAbi(art, abi, readelf) {
  const file = `lib${art.lib}.so`;
  const expected = art.sha256[abi];
  const dest = path.join(destRoot, abi, file);
  if (fs.existsSync(dest) && sha256(dest) === expected) {
    return;
  }
  const local = path.join(art.local, abi, file);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `brcode-${art.lib}-`));
  try {
    let candidate = local;
    if (fs.existsSync(local) && sha256(local) === expected) {
      console.log(`android ${art.lib} ${abi}: using local build ${path.relative(root, local)}`);
    } else {
      candidate = path.join(tmpDir, file);
      console.log(`fetch android ${art.lib} ${abi} (${art.tag})`);
      try {
        await downloadAsset(art, abi, candidate);
      } catch (err) {
        throw art.build ? new Error(`${err.message}; build it locally: ${art.build}`) : err;
      }
      const actual = sha256(candidate);
      if (actual !== expected) {
        throw Object.assign(new Error(`sha256 mismatch for ${art.lib} ${abi}: expected ${expected}, got ${actual}`), {fatal: true});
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
    for (const art of ARTIFACTS) {
      for (const abi of Object.keys(art.sha256)) {
        await fetchAbi(art, abi, readelf);
      }
    }
  } catch (err) {
    // Integrity failures stop the build; an unreachable release only warns, like fetch-android-node.
    console[err.fatal ? 'error' : 'warn'](`fetch-android-git: ${err instanceof Error ? err.message : err}`);
    process.exit(err.fatal ? 1 : 0);
  }
})();
