/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */
// Fetches npm (the version Node 24.21.0 ships) from the npm registry and zips its `package`
// dir into assets/npm/npm.zip. ExecSupport.kt unzips it to filesDir/npm; the terminal runs
// `node filesDir/npm/package/bin/npm-cli.js` (W^X: no exec of app-storage scripts).
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const {spawnSync} = require('child_process');

const NPM_VERSION = '11.19.0';
// dist.integrity from https://registry.npmjs.org/npm/11.19.0; re-pin when NPM_VERSION changes.
const INTEGRITY =
  'sha512-SDd/hHg3KqHE5Ht2NHWxNYNtqCQ2pXAPLl6OtQhPyED5PHsRfrOtO199MZTIG2cQoQ1ZRI9t28shrD+2cr3AAw==';

const outDir = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'assets', 'npm');

class Fatal extends Error {}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    https
      .get(url, {headers: {'User-Agent': 'brcode-fetch-android-npm'}}, res => {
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

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, {cwd, stdio: 'inherit'});
  if (res.status !== 0) {
    throw new Error(`${cmd} failed`);
  }
}

(async () => {
  const stampFile = path.join(outDir, 'stamp');
  if (fs.existsSync(stampFile) && fs.readFileSync(stampFile, 'utf8').trim() === NPM_VERSION) {
    console.log(`fetch-android-npm: npm ${NPM_VERSION} already present, skip`);
    return;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-npm-'));
  try {
    const archive = path.join(tmpDir, 'npm.tgz');
    console.log(`fetch android npm ${NPM_VERSION}`);
    await download(`https://registry.npmjs.org/npm/-/npm-${NPM_VERSION}.tgz`, archive);
    const got = `sha512-${crypto.createHash('sha512').update(fs.readFileSync(archive)).digest('base64')}`;
    if (got !== INTEGRITY) {
      throw new Fatal(`npm-${NPM_VERSION}.tgz ${got} != pinned ${INTEGRITY}`);
    }
    const extracted = path.join(tmpDir, 'out');
    fs.mkdirSync(extracted);
    run('tar', ['-xzf', archive, '-C', extracted]);
    fs.mkdirSync(outDir, {recursive: true});
    const zip = path.join(outDir, 'npm.zip');
    fs.rmSync(zip, {force: true});
    run('zip', ['-qr', zip, 'package'], extracted);
    fs.writeFileSync(stampFile, NPM_VERSION);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
})().catch(err => {
  console.error(`fetch-android-npm: ${err instanceof Error ? err.message : err}`);
  // Offline stays a warning (npm is missing in the app); an integrity failure does not.
  process.exit(err instanceof Fatal ? 1 : 0);
});
