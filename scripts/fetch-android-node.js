const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const VERSION = '24.21.0';
const ASSETS = {
  'arm64-v8a': {
    tag: 'node-android-arm64-24',
    file: `node-android-arm64-${VERSION}.tar.xz`,
  },
  'x86_64': {
    tag: 'node-android-x64-24',
    file: `node-android-x64-${VERSION}.tar.xz`,
  },
};

const destRoot = path.join(
  __dirname,
  '..',
  'android',
  'app',
  'src',
  'main',
  'assets',
  'node',
);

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

async function fetchAbi(abi, spec) {
  const destDir = path.join(destRoot, abi);
  const destNode = path.join(destDir, 'node');
  if (fs.existsSync(destNode) && fs.statSync(destNode).size > 1_000_000) {
    return;
  }
  const url = `https://github.com/Delusions6515/node-android-build/releases/download/${spec.tag}/${spec.file}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-node-'));
  const archive = path.join(tmpDir, spec.file);
  console.log(`fetch android node ${abi} (${spec.file})`);
  await download(url, archive);
  const extracted = path.join(tmpDir, 'out');
  fs.mkdirSync(extracted, {recursive: true});
  const tar = spawnSync('tar', ['-xJf', archive, '-C', extracted], {stdio: 'inherit'});
  if (tar.status !== 0) {
    throw new Error(`tar failed for ${spec.file}`);
  }
  const binary = findNodeBinary(extracted);
  if (!binary) {
    throw new Error(`no node binary in ${spec.file}`);
  }
  fs.mkdirSync(destDir, {recursive: true});
  fs.copyFileSync(binary, destNode);
  fs.chmodSync(destNode, 0o755);
  fs.rmSync(tmpDir, {recursive: true, force: true});
}

(async () => {
  try {
    for (const [abi, spec] of Object.entries(ASSETS)) {
      await fetchAbi(abi, spec);
    }
  } catch (err) {
    console.warn(`fetch-android-node: ${err instanceof Error ? err.message : err}`);
    process.exit(0);
  }
})();
