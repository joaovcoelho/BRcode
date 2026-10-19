/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Fetches the upstream static ripgrep and jq Linux builds into jniLibs/<abi>/librg.so and
// libjq.so; ExecSupport links them as filesDir/bin/rg and bin/jq (exec only from nativeLibraryDir).
// Bumping a version means re-pinning both hashes: `sha256` is the release asset (matches the
// GitHub asset digest and the upstream checksum file), `binSha256` the installed binary.
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const RG = '15.2.0';
const JQ = '1.8.2';
const rg = (triple, sha256, binSha256) => ({
  url: `https://github.com/BurntSushi/ripgrep/releases/download/${RG}/ripgrep-${RG}-${triple}.tar.gz`,
  member: `ripgrep-${RG}-${triple}/rg`,
  sha256,
  binSha256,
});
const jq = (arch, sha256) => ({
  url: `https://github.com/jqlang/jq/releases/download/jq-${JQ}/jq-linux-${arch}`,
  sha256,
  binSha256: sha256,
});
const TOOLS = {
  'arm64-v8a': {
    rg: rg(
      'aarch64-unknown-linux-musl',
      '800b1e7206afe799dfb5a6901f23147cfaabe0e52210538100f61e86e1740915',
      'c14cdb389f34e504d69e386cfc67d5c5d9a730a990de03ca6910b2a15e30386a',
    ),
    jq: jq('arm64', '8b85c817833814ddca00a144c33705546355afccf0cf39b188f3cdb48b852309'),
  },
  'x86_64': {
    rg: rg(
      'x86_64-unknown-linux-musl',
      '33e15bcf1624b25cdd2a55813a47a2f95dbe126268203e76aa6a585d1e7b149c',
      'e62198eb19b136b88c330af83647b5a962cb99b6b1f066758568f12de1974849',
    ),
    jq: jq('amd64', 'b1c22172dd303f3be49e935aa56aa48a8b7a46e0bc838b4997d3bb451495870f'),
  },
};

const jniLibs = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'jniLibs');

class Fatal extends Error {}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    https
      .get(url, {headers: {'User-Agent': 'brcode-fetch-android-tools'}}, res => {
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

async function fetchTool(abi, name, spec) {
  const dest = path.join(jniLibs, abi, `lib${name}.so`);
  if (fs.existsSync(dest)) {
    if (sha256(dest) === spec.binSha256) {
      return;
    }
    // Never leave an unpinned binary behind if the re-download below fails.
    fs.rmSync(dest, {force: true});
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `brcode-${name}-`));
  try {
    const asset = path.join(tmpDir, path.basename(spec.url));
    console.log(`fetch android ${name} ${abi} (${path.basename(spec.url)})`);
    await download(spec.url, asset);
    const got = sha256(asset);
    if (got !== spec.sha256) {
      throw new Fatal(`${path.basename(spec.url)} sha256 ${got} != pinned ${spec.sha256}`);
    }
    let binary = asset;
    if (spec.member) {
      const out = path.join(tmpDir, 'out');
      fs.mkdirSync(out);
      const tar = spawnSync('tar', ['-xzf', asset, '-C', out, spec.member], {stdio: 'inherit'});
      if (tar.status !== 0) {
        throw new Fatal(`tar could not extract ${spec.member}`);
      }
      binary = path.join(out, spec.member);
    }
    const binSha = sha256(binary);
    if (binSha !== spec.binSha256) {
      throw new Fatal(`${abi} ${name} sha256 ${binSha} != pinned ${spec.binSha256}`);
    }
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.copyFileSync(binary, dest);
    fs.chmodSync(dest, 0o755);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
}

(async () => {
  try {
    for (const [abi, tools] of Object.entries(TOOLS)) {
      for (const [name, spec] of Object.entries(tools)) {
        await fetchTool(abi, name, spec);
      }
    }
  } catch (err) {
    console.error(`fetch-android-tools: ${err instanceof Error ? err.message : err}`);
    // Offline stays a warning so `npm run android` still builds; integrity failures do not.
    process.exit(err instanceof Fatal ? 1 : 0);
  }
})();
