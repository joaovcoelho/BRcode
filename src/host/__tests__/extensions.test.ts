/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/// <reference types="node" />

// U8 lifecycle against the real src/host/vsix-unpack.js (run with this Node) and a mock
// extension host that records what Hermes writes to it.

import {execFile} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import {bootServices, disposeServices} from '../../core';
import {registerCommands} from '../../core/commands';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {registerExtHost} from '../../core/extHost';
import {registerWorkspace} from '../../core/workspace';
import {listCommands} from '../commands';
import {setExtHostSpawn, startExtHost, stopExtHost} from '../extHost';
import {closeFolder, openFolder} from '../workspace';
import {
  applyContributes,
  contributedLanguage,
  contributedViews,
  extensionSnippets,
  installExtension,
  listExtensions,
  registerExtensions,
  setEnablement,
  setVsixRunner,
  uninstallExtension,
} from '../extensions';

const mockFiles = fs.mkdtempSync(path.join(os.tmpdir(), 'brx-'));

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => mockFiles),
    workspacePosixRoot: jest.fn(() => mockFiles),
  },
}));

jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    appDirs: jest.fn(() => ({
      appRoot: mockFiles,
      extensionsPath: `${mockFiles}/extensions`,
      userDataPath: `${mockFiles}/user`,
    })),
  },
}));

jest.mock('../../../specs/NativeBRCoreProc', () => ({
  __esModule: true,
  default: {prepareEh: jest.fn(async () => `${mockFiles}/eh/dist`), which: jest.fn(async () => process.execPath)},
}));

const ROOT = path.resolve(__dirname, '../../..');
const FIXTURES = path.join(ROOT, 'src/host/__tests__/fixtures');
const EXT_DIR = `${mockFiles}/extensions`;
const GRANT = 'content://com.android.externalstorage.documents/tree/primary%3AProj';
const config = new Map<string, string>();

/** A VSIX: every file of `dir` under extension/, deflated, plus the vsce manifest. */
function vsix(dir: string, name: string): string {
  const entries: Array<[string, Buffer]> = [['extension.vsixmanifest', Buffer.from('<x/>')]];
  const walk = (d: string, rel: string) =>
    fs.readdirSync(d, {withFileTypes: true}).forEach(e =>
      e.isDirectory()
        ? walk(path.join(d, e.name), `${rel}${e.name}/`)
        : entries.push([`extension/${rel}${e.name}`, fs.readFileSync(path.join(d, e.name))]),
    );
  walk(dir, '');
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [file, body] of entries) {
    const data = zlib.deflateRawSync(body);
    const nameBuf = Buffer.from(file);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(body.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(body.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    central.push(cen, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cenBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cenBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  const out = path.join(mockFiles, name);
  fs.writeFileSync(out, Buffer.concat([...locals, cenBuf, eocd]));
  return out;
}

/** A copy of fixture `name` with its package.json fields overridden. */
function variant(name: string, fields: Record<string, unknown>): string {
  const out = fs.mkdtempSync(path.join(mockFiles, 'v-'));
  fs.cpSync(path.join(FIXTURES, name), out, {recursive: true});
  const file = path.join(out, 'package.json');
  fs.writeFileSync(file, JSON.stringify({...JSON.parse(fs.readFileSync(file, 'utf8')), ...fields}));
  return out;
}

/** A mock host: echoes the commands of the extensions it would run, `activated` for `*` ones. */
function mockHost() {
  const written: string[] = [];
  const spawn = jest.fn((req: {onStdout: (line: string) => void}) => {
    queueMicrotask(() => req.onStdout(JSON.stringify({type: 'VSCODE_EXTHOST_IPC_READY'})));
    return {
      pid: 1,
      write: (data: string) => {
        written.push(data);
        const msg = JSON.parse(data);
        if (msg.type !== 'start') {
          return;
        }
        queueMicrotask(() => {
          const runnable = fs.existsSync(EXT_DIR)
            ? fs
                .readdirSync(EXT_DIR)
                .filter(d => !d.startsWith('.'))
                .map(d => JSON.parse(fs.readFileSync(path.join(EXT_DIR, d, 'package.json'), 'utf8')))
                .filter(p => !msg.disabledExtensionIds.includes(`${p.publisher}.${p.name}`))
            : [];
          const items = runnable.flatMap(p => (p.contributes?.commands ?? []).map((c: {command: string; title: string}) => ({id: c.command, title: c.title})));
          req.onStdout(JSON.stringify({type: 'commands', items}));
          req.onStdout(JSON.stringify({type: 'initialized', pid: 1}));
          runnable
            .filter(p => p.activationEvents?.includes('*'))
            .forEach(p => req.onStdout(JSON.stringify({type: 'activated', id: `${p.publisher}.${p.name}`})));
        });
      },
      kill: jest.fn(),
    };
  });
  return {spawn, written};
}

function boot(): void {
  disposeServices();
  bootServices();
  registerWorkspace();
  registerCommands();
  registerConfiguration({fs: memoryFs(config), userDataPath: `${mockFiles}/user`, posixRoot: mockFiles});
  registerExtHost();
  registerExtensions();
}

describe('G-EXT', () => {
  let host: ReturnType<typeof mockHost>;

  beforeEach(async () => {
    config.clear();
    fs.rmSync(EXT_DIR, {recursive: true, force: true});
    fs.mkdirSync(EXT_DIR, {recursive: true});
    boot();
    setVsixRunner(
      args =>
        new Promise(resolve =>
          execFile(process.execPath, [path.join(ROOT, 'src/host/vsix-unpack.js'), ...args], (err, stdout, stderr) =>
            resolve({stdout, stderr, exitCode: err ? Number(err.code) || 1 : 0}),
          ),
        ),
    );
    await openFolder(GRANT);
    host = mockHost();
    setExtHostSpawn(host.spawn);
    await startExtHost({posixRoot: `file://${mockFiles}`, execPath: process.execPath, trusted: true});
  });

  afterEach(async () => {
    setVsixRunner(undefined);
    await stopExtHost();
    await closeFolder();
    disposeServices();
  });

  afterAll(() => fs.rmSync(mockFiles, {recursive: true, force: true}));

  test('an installed vsix lists enabled, is added with no restart and survives a re-boot', async () => {
    const dto = await installExtension(vsix(path.join(FIXTURES, 'brcode-noop'), 'noop.vsix'));
    expect(dto).toEqual({
      id: 'brcode.brcode-noop',
      version: '0.0.1',
      name: 'brcode-noop',
      enablement: 'enabled',
      location: `file://${EXT_DIR}/brcode.brcode-noop-0.0.1`,
      hasCode: true,
    });
    expect(fs.existsSync(`${EXT_DIR}/brcode.brcode-noop-0.0.1/extension.js`)).toBe(true);
    expect(host.spawn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(host.written[1])).toEqual({type: 'delta', disabledExtensionIds: []});
    boot();
    expect(listExtensions()).toEqual([dto]);
  });

  test('a code extension is installed only after the warning is accepted', async () => {
    const confirm = jest.fn(async () => false);
    await expect(installExtension(vsix(path.join(FIXTURES, 'brcode-noop'), 'noop.vsix'), confirm)).rejects.toMatchObject({
      code: 'Cancelled',
    });
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({id: 'brcode.brcode-noop', hasCode: true}));
    expect(fs.readdirSync(EXT_DIR)).toEqual([]);
    expect(listExtensions()).toEqual([]);
  });

  test('a pending confirm leaves only staging on disk; cancelling a reinstall keeps the old copy', async () => {
    const noop = vsix(path.join(FIXTURES, 'brcode-noop'), 'noop.vsix');
    let seen: string[] = [];
    await installExtension(noop, async () => {
      seen = fs.readdirSync(EXT_DIR);
      return true;
    });
    expect(seen).toEqual([expect.stringMatching(/^\.staging-/)]);
    await expect(installExtension(vsix(path.join(FIXTURES, 'brcode-noop'), 'noop.vsix'), async () => false)).rejects.toMatchObject({
      code: 'Cancelled',
    });
    expect(fs.readdirSync(EXT_DIR)).toEqual(['brcode.brcode-noop-0.0.1']);
    expect(fs.existsSync(`${EXT_DIR}/brcode.brcode-noop-0.0.1/extension.js`)).toBe(true);
  });

  test('an upgrade replaces the old version dir, so uninstall leaves nothing', async () => {
    await installExtension(vsix(path.join(FIXTURES, 'brcode-snippets-fixture'), 's.vsix'));
    const v2 = variant('brcode-snippets-fixture', {version: '0.0.2'});
    await installExtension(vsix(v2, 's2.vsix'));
    expect(fs.readdirSync(EXT_DIR)).toEqual(['brcode.brcode-snippets-0.0.2']);
    await uninstallExtension('brcode.brcode-snippets');
    expect(fs.readdirSync(EXT_DIR)).toEqual([]);
  });

  test('a vsix with an invalid publisher is refused with a typed error', async () => {
    const bad = variant('brcode-snippets-fixture', {publisher: 'evil/../x'});
    await expect(installExtension(vsix(bad, 'p.vsix'))).rejects.toMatchObject({
      code: 'CorruptVsix',
      message: 'corrupt vsix: package.json has an invalid publisher',
    });
    expect(fs.readdirSync(EXT_DIR)).toEqual([]);
  });

  test('disabling the activated * fixture restarts the host and its command is gone', async () => {
    await installExtension(vsix(path.join(FIXTURES, 'brcode-noop'), 'noop.vsix'));
    // The mock host is restarted to see it, as the device host would activate it after the delta.
    await stopExtHost();
    await startExtHost({posixRoot: `file://${mockFiles}`, execPath: process.execPath, trusted: true});
    await new Promise(r => setTimeout(r, 10));
    expect(listCommands().map(c => c.id)).toContain('brcodeNoop.hello');
    const spawns = host.spawn.mock.calls.length;
    await setEnablement('brcode.brcode-noop', 'disabled');
    expect(host.spawn).toHaveBeenCalledTimes(spawns + 1);
    expect(JSON.parse(host.written[host.written.length - 1]).disabledExtensionIds).toEqual(['brcode.brcode-noop']);
    expect(listCommands().map(c => c.id)).not.toContain('brcodeNoop.hello');
    expect(listExtensions()[0]?.enablement).toBe('disabled');
  });

  test('disabling a never-activated extension removes it through a delta, no restart', async () => {
    await installExtension(vsix(path.join(FIXTURES, 'brcode-snippets-fixture'), 's.vsix'));
    await setEnablement('brcode.brcode-snippets', 'disabled');
    expect(host.spawn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(host.written[host.written.length - 1])).toEqual({
      type: 'delta',
      disabledExtensionIds: ['brcode.brcode-snippets'],
    });
  });

  test('a corrupt vsix gives a typed error and leaves no partial dir', async () => {
    const bad = path.join(mockFiles, 'bad.vsix');
    fs.writeFileSync(bad, 'PK\u0003\u0004 not really a zip');
    await expect(installExtension(bad)).rejects.toMatchObject({code: 'CorruptVsix', message: 'corrupt vsix: not a zip'});
    const noPkg = vsix(path.join(FIXTURES, 'brcode-snippets-fixture', 'snippets'), 'nopkg.vsix');
    await expect(installExtension(noPkg)).rejects.toMatchObject({code: 'CorruptVsix'});
    expect(fs.readdirSync(EXT_DIR)).toEqual([]);
    expect(listExtensions()).toEqual([]);
  });

  test('%displayName% resolves through package.nls.json', async () => {
    const dto = await installExtension(vsix(path.join(FIXTURES, 'brcode-snippets-fixture'), 's.vsix'));
    expect(dto.name).toBe('BRcode Snippets');
    expect(dto.hasCode).toBe(false);
  });

  test('snippets of an enabled extension complete for python and vanish when it is disabled', async () => {
    await installExtension(vsix(path.join(FIXTURES, 'brcode-snippets-fixture'), 's.vsix'));
    const item = {label: 'ifmain', insertText: "if __name__ == '__main__':\n    main()", kind: 'snippet', snippet: true};
    expect(extensionSnippets('python')).toEqual([item]);
    expect(extensionSnippets('javascript')).toEqual([]);
    await setEnablement('brcode.brcode-snippets', 'disabled');
    expect(extensionSnippets('python')).toEqual([]);
  });

  test('uninstall removes the dir and the registry entry', async () => {
    await installExtension(vsix(path.join(FIXTURES, 'brcode-snippets-fixture'), 's.vsix'));
    await uninstallExtension('brcode.brcode-snippets');
    expect(fs.readdirSync(EXT_DIR)).toEqual([]);
    expect(listExtensions()).toEqual([]);
    boot();
    expect(listExtensions()).toEqual([]);
    expect(extensionSnippets()).toEqual([]);
  });

  test('a vsix outside the workspace and extensions dir is refused', async () => {
    await expect(installExtension('file:///sdcard/Download/x.vsix')).rejects.toMatchObject({code: 'Foreign'});
  });

  test('contributes config languages views; unknown kind ignored', () => {
    applyContributes({
      contributes: {
        configuration: {properties: {'fixture.enable': {type: 'boolean', default: true}}},
        languages: [{id: 'fixture', extensions: ['.fixture']}],
        views: {explorer: [{id: 'fixture.view', name: 'Fixture View'}]},
        chat: {},
      },
    });
    expect(contributedLanguage('note.fixture')).toBe('fixture');
    expect(contributedViews()).toEqual([{id: 'fixture.view', name: 'Fixture View'}]);
  });
});
