// Copies the Node scripts run from filesDir/bin into the APK assets (ExecSupport.kt SCRIPTS).
const fs = require('fs');
const path = require('path');

const assets = flavor => path.join(__dirname, '..', 'android', 'app', 'src', flavor, 'assets');

function copyAsset(name, destDir = assets('main')) {
  const src = path.join(__dirname, '..', 'src', 'host', name);
  if (!fs.existsSync(src)) {
    console.warn(name + ' missing; skip copy');
    return;
  }
  fs.mkdirSync(destDir, {recursive: true});
  fs.copyFileSync(src, path.join(destDir, name));
}

copyAsset('vsix-unpack.js');
// The glibc runtime is for the full flavor only. The second line drops the copy an older checkout has in main.
copyAsset('glibc-unpack.js', assets('full'));
fs.rmSync(path.join(assets('main'), 'glibc-unpack.js'), {force: true});
copyAsset('brcode-cli.js');
copyAsset('brcode-pip.py');

copyAsset('brcode-node-preload.cjs');
