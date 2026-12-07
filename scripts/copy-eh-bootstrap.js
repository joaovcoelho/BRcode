// Copies the Node scripts run from filesDir/bin into the APK assets (ExecSupport.kt SCRIPTS).
const fs = require('fs');
const path = require('path');

const destDir = path.join(
  __dirname,
  '..',
  'android',
  'app',
  'src',
  'main',
  'assets',
);

function copyAsset(name) {
  const src = path.join(__dirname, '..', 'src', 'host', name);
  if (!fs.existsSync(src)) {
    console.warn(name + ' missing; skip copy');
    return;
  }
  fs.mkdirSync(destDir, {recursive: true});
  fs.copyFileSync(src, path.join(destDir, name));
}

copyAsset('vsix-unpack.js');
copyAsset('glibc-unpack.js');
copyAsset('brcode-cli.js');
copyAsset('brcode-pip.py');

copyAsset('brcode-node-preload.cjs');
