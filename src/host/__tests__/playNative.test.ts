/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/** @jest-environment node */
// The play edition's rules below pip and npm, run with the host's python3 (with pip), node and npm.
import {execFileSync, spawnSync} from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const ROOT = path.resolve(__dirname, '../../..');
const PRELOAD = path.join(ROOT, 'src/host/brcode-node-preload.cjs');
const HOOK_DIR = path.join(ROOT, 'android/app/src/play/assets');
const NPM = path.join(execFileSync('npm', ['root', '-g'], {encoding: 'utf8'}).trim(), 'npm/bin/npm-cli.js');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brp-')));
afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

function write(dir: string, files: Record<string, string>): string {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), {recursive: true});
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}

const project = (name: string) =>
  write(path.join(tmp, name), {
    'package.json': JSON.stringify({name, version: '1.0.0', scripts: {postinstall: 'echo ran > ran.txt', hello: 'echo hello'}}),
    'node_modules/x/y.node': '\x7fELF',
  });

const npm = (cwd: string, flavor: string, args: string[]) =>
  spawnSync(process.execPath, ['--require', PRELOAD, NPM, ...args, '--offline', '--no-audit', '--no-fund'], {
    cwd,
    encoding: 'utf8',
    env: {PATH: process.env.PATH, HOME: tmp, BRCODE_REAL_PLATFORM: 'android', BRCODE_FLAVOR: flavor, npm_config_prefix: path.join(tmp, 'prefix')},
  });

test('play: npm called directly runs no install script, even when asked to', () => {
  const dir = project('play');
  npm(dir, 'play', ['rebuild', '--ignore-scripts=false']);
  expect(fs.existsSync(path.join(dir, 'ran.txt'))).toBe(false);
  expect(fs.existsSync(path.join(dir, 'node_modules/x/y.node'))).toBe(true);
  expect(npm(dir, 'play', ['run', 'hello']).stdout).toContain('hello');
});

test('play: a command that installs nothing deletes nothing', () => {
  const dir = project('reading');
  for (const args of [['ls'], ['-v']]) {
    const res = npm(dir, 'play', args);
    expect(res.stderr).not.toContain('removed native module');
    expect(fs.existsSync(path.join(dir, 'node_modules/x/y.node'))).toBe(true);
  }
});

test('play: an install removes only the *.node file it brought; the one that was there stays', () => {
  const dep = write(path.join(tmp, 'dep'), {'package.json': JSON.stringify({name: 'dep', version: '1.0.0'}), 'z.node': '\x7fELF'});
  execFileSync(process.execPath, [NPM, 'pack', '--offline', '--pack-destination', tmp], {cwd: dep, stdio: 'ignore'});
  const dir = write(path.join(tmp, 'install'), {'package.json': JSON.stringify({name: 'i', version: '1.0.0'}), 'node_modules/.old/y.node': '\x7fELF'});
  const res = npm(dir, 'play', ['install', path.join(tmp, 'dep-1.0.0.tgz')]);
  expect(res.stderr).toContain('removed native module');
  expect(res.status).toBe(1);
  expect(fs.existsSync(path.join(dir, 'node_modules/dep/package.json'))).toBe(true);
  expect(fs.existsSync(path.join(dir, 'node_modules/dep/z.node'))).toBe(false);
  expect(fs.existsSync(path.join(dir, 'node_modules/.old/y.node'))).toBe(true);
});

test('full: npm is untouched', () => {
  const dir = project('full');
  expect(npm(dir, 'full', ['run', 'postinstall']).status).toBe(0);
  expect(fs.existsSync(path.join(dir, 'node_modules/x/y.node'))).toBe(true);
});

/** The preload where the app puts it, <data>/files/bin, running `code` next to the programs of <data>/files/ext. */
function inApp(code: string, flavor = 'play') {
  const data = path.join(tmp, 'data');
  write(path.join(data, 'files'), {
    'bin/brcode-node-preload.cjs': fs.readFileSync(PRELOAD, 'utf8'),
    'ext/elf': '\x7fELF',
    'ext/marker': 'BRCODE_NATIVE_BLOCKED\n',
    'ext/y.node': 'BRCODE_NATIVE_BLOCKED\n',
    'ext/script.sh': 'echo script\n',
  });
  return spawnSync(process.execPath, ['--require', path.join(data, 'files/bin/brcode-node-preload.cjs'), '-e', code], {
    cwd: path.join(data, 'files/ext'),
    encoding: 'utf8',
    env: {PATH: process.env.PATH, BRCODE_REAL_PLATFORM: 'android', BRCODE_FLAVOR: flavor},
  }).stdout.trim();
}

const WAYS = `const cp = require('child_process');
const say = e => console.log(e && e.code);
const sync = run => { try { run(); console.log('ran'); } catch (e) { say(e); } };
sync(() => require('./y.node'));
sync(() => cp.execFileSync('./elf'));
sync(() => cp.execSync('/system/bin/linker64 ./elf'));
say(cp.spawnSync('./marker').error);
sync(() => cp.execFileSync('/system/bin/sh', ['-c', '/system/bin/linker64 /x']));
cp.spawn('./marker').on('error', e => { say(e); cp.execFile('/system/bin/linker64', ['./elf'], say); });`;

test('play: every way to run or load native code from app storage ends in BRCODE_NATIVE_BLOCKED', () => {
  expect(inApp(WAYS).split('\n')).toEqual(Array(7).fill('BRCODE_NATIVE_BLOCKED'));
});

test('play: a script and a program of the system still run', () => {
  expect(inApp("const cp = require('child_process'); console.log(cp.execFileSync('sh', ['script.sh']).toString())")).toBe('script');
});

test('play: naming the linker is not using it', () => {
  // The shell is named: the preload's Android default, /system/bin/sh, is not on every host.
  expect(inApp("console.log(require('child_process').execSync('echo linker; echo /system/bin/linker64', {shell: '/bin/sh'}).toString())")).toBe('linker\n/system/bin/linker64');
});

test('play: a child node started with an empty environment still loads no addon', () => {
  const child = `try { require('./y.node'); console.log('loaded'); } catch (e) { console.log(e.code); }`;
  const code = `const cp = require('child_process');
const child = ${JSON.stringify(child)};
console.log(cp.spawnSync(process.execPath, ['-e', child], {env: {}}).stdout.toString().trim());
console.log(cp.execFileSync(process.execPath, ['-e', child], {env: {}}).toString().trim());
delete process.env.NODE_OPTIONS;
cp.spawn(process.execPath, ['-e', child], {env: {PATH: process.env.PATH}}).stdout.on('data', d => console.log(String(d).trim()));`;
  expect(inApp(code).split('\n')).toEqual(Array(3).fill('BRCODE_NATIVE_BLOCKED'));
});

test('full: nothing is blocked', () => {
  expect(inApp("console.log(require('child_process').spawnSync('./marker').error.code)", 'full')).toBe('EACCES');
});

test('python: only a library in app storage outside the Python home is refused', () => {
  const home = path.join(tmp, 'data/files/python');
  const code = `import runpy,sys
r = runpy.run_path(sys.argv[1])['refused']
home, data = sys.argv[2], sys.argv[3]
print(bool(r('import', ('x', data + '/files/home/x.so'), home)), bool(r('ctypes.dlopen', (data + '/cache/y.so',), home)),
      bool(r('import', ('x', home + '/lib/z.so'), home)), bool(r('ctypes.dlopen', ('libc.so',), home)), bool(r('import', ('os', None), home)))`;
  const out = execFileSync('python3', ['-c', code, path.join(HOOK_DIR, '_brcode_play.py'), home, path.join(tmp, 'data')], {encoding: 'utf8'});
  expect(out.trim()).toBe('True True False False False');
});

/** A wheel of one module file, installed by `python3 -m pip` with the play hook loaded as on the device. */
function pipInstall(name: string, body: string) {
  const dir = path.join(tmp, name);
  const info = `${name}-1.0.dist-info`;
  write(path.join(dir, 'src'), {
    [`${name}/lib.bin`]: body,
    [`${info}/METADATA`]: `Metadata-Version: 2.1\nName: ${name}\nVersion: 1.0\n`,
    [`${info}/WHEEL`]: 'Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n',
    [`${info}/RECORD`]: '',
  });
  const wheel = path.join(dir, `${name}-1.0-py3-none-any.whl`);
  execFileSync('python3', ['-c', 'import shutil,sys\nshutil.move(shutil.make_archive(sys.argv[2], "zip", sys.argv[1]), sys.argv[2])', path.join(dir, 'src'), wheel]);
  write(path.join(dir, 'start'), {'sitecustomize.py': 'import _brcode_play\n'});
  const res = spawnSync('python3', ['-m', 'pip', 'install', '--no-index', '--no-deps', '--target', path.join(dir, 'site'), wheel], {
    encoding: 'utf8',
    env: {...process.env, PYTHONPATH: `${path.join(dir, 'start')}:${HOOK_DIR}`, PYTHONDONTWRITEBYTECODE: '1'},
  });
  return {res, installed: fs.existsSync(path.join(dir, 'site', name, 'lib.bin'))};
}

test('play: python -m pip refuses a wheel with an ELF file, whatever its name and tag', () => {
  const {res, installed} = pipInstall('native', '\x7fELF');
  expect(res.stderr).toContain('native has native code, which this edition cannot run.');
  expect(installed).toBe(false);
});

test('play: python -m pip installs a pure wheel', () => {
  const {res, installed} = pipInstall('pure', 'text');
  expect(res.status).toBe(0);
  expect(installed).toBe(true);
});

test('python: starting the linker or native code from app storage is refused', () => {
  const data = path.join(tmp, 'pydata');
  write(path.join(data, 'files'), {'ext/elf': '\x7fELF', 'ext/marker': 'BRCODE_NATIVE_BLOCKED\n', 'ext/script.sh': 'echo\n'});
  const code = `import runpy,sys
r = runpy.run_path(sys.argv[1])['refused_start']
home, ext = sys.argv[2] + '/files/python', sys.argv[2] + '/files/ext/'
say = lambda event, *args: print(bool(r(event, args, home)))
say('subprocess.Popen', ext + 'elf', [ext + 'elf'])
say('os.posix_spawn', ext + 'marker', [b'marker'])
say('subprocess.Popen', '/system/bin/linker64', ['linker64', ext + 'elf'])
say('subprocess.Popen', '/system/bin/sh', ['/system/bin/sh', '-c', '/system/bin/linker64 ./x'])
say('os.system', b'linker64 ./x')
say('subprocess.Popen', ext + 'script.sh', [ext + 'script.sh'])
say('subprocess.Popen', 'grep', ['grep', 'linker', 'a.txt'])
say('open', ext + 'elf', 'r')`;
  const out = execFileSync('python3', ['-c', code, path.join(HOOK_DIR, '_brcode_play.py'), data], {encoding: 'utf8'});
  expect(out.trim().split('\n')).toEqual(['True', 'True', 'True', 'True', 'True', 'False', 'False', 'False']);
});

test('python: a library named without a path is refused when LD_LIBRARY_PATH finds it in app storage', () => {
  const data = write(path.join(tmp, 'ld'), {'files/home/lib/libx.so': 'x', 'files/home/lib/liby.so': 'x', 'system/liby.so': 'x'});
  const code = `import os,runpy,sys
r = runpy.run_path(sys.argv[1])['refused']
data = sys.argv[2]
os.environ['LD_LIBRARY_PATH'] = sys.argv[3]
for name in ('libx.so', 'liby.so', 'libc.so'):
    print(bool(r('ctypes.dlopen', (name,), data + '/files/python')))`;
  // A system folder outside the app's data, first: it wins, as for the linker.
  const system = write(path.join(tmp, 'ld-system'), {'liby.so': 'x'});
  const out = execFileSync('python3', ['-c', code, path.join(HOOK_DIR, '_brcode_play.py'), data, `${system}:${data}/files/home/lib`], {encoding: 'utf8'});
  expect(out.trim().split('\n')).toEqual(['True', 'False', 'False']);
});
