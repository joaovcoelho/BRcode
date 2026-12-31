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
import {bootServices, disposeServices} from '../../core';
import {registerCommands} from '../../core/commands';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {registerExtHost} from '../../core/extHost';
import {registerWorkspace} from '../../core/workspace';
import {listCommands} from '../commands';
import {setExtHostSpawn, startExtHost, stopExtHost} from '../extHost';
import {storageGet, storageSet} from '../configuration';
import {closeFolder, openFolder} from '../workspace';
import {buildVsix} from './fixtures/vsix';
import {
  applyContributes,
  backfillContributes,
  contributedLanguage,
  contributedViews,
  extensionSnippets,
  installExtension,
  listExtensions,
  localizeManifest,
  readManifestCommands,
  readTitleActions,
  registerExtensions,
  setEnablement,
  setVsixRunner,
  needsNative,
  sweepStaging,
  uninstallExtension,
} from '../extensions';

const withoutLocation = <T extends {location?: string}>(views: T[]) => views.map(({location: _location, ...v}) => v);

const mockFiles = fs.mkdtempSync(path.join(os.tmpdir(), 'brx-'));

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: jest.fn(() => ''),
    hasPersistedPermission: jest.fn(() => false),
    posixRoot: jest.fn(() => mockFiles),
    posixReadText: jest.fn(async (p: string) => require('fs').readFileSync(p, 'utf8')),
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

/** A VSIX of `dir`, written to mockFiles/name. */
function vsix(dir: string, name: string): string {
  const out = path.join(mockFiles, name);
  fs.writeFileSync(out, buildVsix(dir));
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

  test('play knows Antigravity by name, an installed package by what it holds, and keeps that after an uninstall', async () => {
    const run = (needs: boolean) =>
      setVsixRunner(async args => {
        const out = args[0] === 'install' ? {id: 'brcode.brcode-noop', version: '0.0.1', dir: 'brcode.brcode-noop-0.0.1', staging: '.staging-1', manifest: {main: 'a.js'}, snippets: [], needsNative: needs} : {};
        return {stdout: JSON.stringify(out), stderr: '', exitCode: 0};
      });
    const file = `${EXT_DIR}/x.vsix`;
    expect(needsNative('Google.google-antigravity')).toBe(true);
    run(true);
    await installExtension(file);
    expect(needsNative('brcode.brcode-noop')).toBe(true);
    await uninstallExtension('brcode.brcode-noop');
    expect(needsNative('brcode.brcode-noop')).toBe(true);
    run(false);
    await installExtension(file);
    expect(needsNative('brcode.brcode-noop')).toBe(false);
  });

  test('sweepStaging removes leftovers of a killed install and keeps installed extensions', async () => {
    await installExtension(vsix(path.join(FIXTURES, 'brcode-noop'), 'noop.vsix'));
    fs.mkdirSync(path.join(EXT_DIR, '.staging-123', 'dist'), {recursive: true});
    fs.writeFileSync(path.join(EXT_DIR, '.download-a.b.vsix'), 'x');
    fs.writeFileSync(path.join(EXT_DIR, '.download-a.b.vsix.progress'), '1 2');
    fs.writeFileSync(path.join(EXT_DIR, '.picked-c.vsix'), 'x');
    await sweepStaging();
    expect(fs.readdirSync(EXT_DIR)).toEqual(['brcode.brcode-noop-0.0.1']);
  });

  test('an install started during the boot sweep waits for it, so the sweep cannot delete its staging dir', async () => {
    const order: string[] = [];
    const real = path.join(ROOT, 'src/host/vsix-unpack.js');
    setVsixRunner(
      args =>
        new Promise(resolve => {
          order.push(`${args[0]} start`);
          const run = () =>
            execFile(process.execPath, [real, ...args], (err, stdout, stderr) => {
              order.push(`${args[0]} end`);
              resolve({stdout, stderr, exitCode: err ? Number(err.code) || 1 : 0});
            });
          return args[0] === 'sweep' ? setTimeout(run, 50) : run();
        }),
    );
    registerExtensions();
    await installExtension(vsix(path.join(FIXTURES, 'brcode-noop'), 'noop.vsix'));
    expect(order.slice(0, 3)).toEqual(['sweep start', 'sweep end', 'install start']);
    expect(fs.readdirSync(EXT_DIR)).toEqual(['brcode.brcode-noop-0.0.1']);
  });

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
    expect(withoutLocation(contributedViews())).toEqual([
      {id: 'fixture.view', name: 'Fixture View', type: 'tree', extensionId: ''},
    ]);
  });

  test('contributes.views records the view type and extension id', () => {
    applyContributes({
      publisher: 'pub',
      name: 'ext',
      contributes: {
        views: {
          explorer: [
            {id: 'pub.web', name: 'Web', type: 'webview'},
            {id: 'pub.tree', name: 'Tree'},
          ],
        },
      },
    });
    expect(withoutLocation(contributedViews().filter(v => v.id.startsWith('pub.')))).toEqual([
      {id: 'pub.web', name: 'Web', type: 'webview', extensionId: 'pub.ext'},
      {id: 'pub.tree', name: 'Tree', type: 'tree', extensionId: 'pub.ext'},
    ]);
  });

  test('a view says where its manifest puts it: built-in containers and viewsContainers by area and title', () => {
    applyContributes({
      publisher: 'loc',
      name: 'ext',
      contributes: {
        viewsContainers: {activitybar: [{id: 'loc-side', title: 'Loc'}], panel: [{id: 'loc-panel', title: '%loc.panel%'}]},
        views: {
          explorer: [{id: 'loc.a', name: 'A'}],
          'loc-side': [{id: 'loc.b', name: 'B', type: 'webview'}],
          'loc-panel': [{id: 'loc.c', name: 'C', type: 'webview'}],
        },
      },
    });
    expect(contributedViews().filter(v => v.id.startsWith('loc.')).map(v => v.location)).toEqual([
      'Side bar · Explorer',
      'Side bar · Loc',
      'Panel',
    ]);
  });

  describe('persisted contributions', () => {
    const contributes = {
      languages: [{id: 'fixture', extensions: ['.fixture']}],
      views: {explorer: [{id: 'brcode.web', name: 'Web', type: 'webview'}]},
    };
    const install = () => installExtension(vsix(variant('brcode-noop', {contributes}), 'c.vsix'));
    const expectContributed = () => {
      expect(contributedLanguage('a.fixture')).toBe('fixture');
      expect(withoutLocation(contributedViews())).toEqual([
        {id: 'brcode.web', name: 'Web', type: 'webview', extensionId: 'brcode.brcode-noop'},
      ]);
    };

    test('contributions survive a restart', async () => {
      await install();
      expectContributed();
      registerExtensions();
      expectContributed();
    });

    test('a disabled extension contributes nothing, and enabling restores it', async () => {
      await install();
      await setEnablement('brcode.brcode-noop', 'disabled');
      expect(contributedViews()).toEqual([]);
      expect(contributedLanguage('a.fixture')).toBeUndefined();
      await setEnablement('brcode.brcode-noop', 'enabled');
      expectContributed();
    });

    test('uninstalling removes its contributions', async () => {
      await install();
      await uninstallExtension('brcode.brcode-noop');
      expect(contributedViews()).toEqual([]);
      expect(contributedLanguage('a.fixture')).toBeUndefined();
      registerExtensions();
      expect(contributedViews()).toEqual([]);
    });

    test('extensions installed before contributions were stored are backfilled from package.json', async () => {
      await install();
      await storageSet('extensions.contributes', {}, 'app');
      registerExtensions();
      await backfillContributes();
      expectContributed();
    });

    test('backfill keeps entries another writer stored while it was reading manifests', async () => {
      await install();
      await storageSet('extensions.contributes', {}, 'app');
      const backfill = backfillContributes();
      const other = {publisher: 'x', name: 'y', contributes: {}};
      await storageSet('extensions.contributes', {'x.y': other}, 'app');
      await backfill;
      const bag = storageGet('extensions.contributes', 'app') as Record<string, unknown>;
      expect(bag['x.y']).toEqual(other);
      expect(Object.keys(bag).sort()).toEqual(['brcode.brcode-noop', 'x.y']);
    });

    test('backfill does not overwrite an entry a reinstall stored while it was reading manifests', async () => {
      await install();
      await storageSet('extensions.contributes', {}, 'app');
      const backfill = backfillContributes();
      const fresh = {publisher: 'brcode', name: 'brcode-noop', contributes: {commands: []}};
      await storageSet('extensions.contributes', {'brcode.brcode-noop': fresh}, 'app');
      await backfill;
      expect((storageGet('extensions.contributes', 'app') as Record<string, unknown>)['brcode.brcode-noop']).toEqual(fresh);
    });

    describe('with %key% view names', () => {
      const placeholders = {views: {explorer: [{id: 'brcode.web', name: '%web.title%', type: 'webview'}]}};
      const installLocalized = () => {
        const dir = variant('brcode-noop', {contributes: placeholders});
        fs.writeFileSync(path.join(dir, 'package.nls.json'), JSON.stringify({'web.title': 'Pet Panel'}));
        return installExtension(vsix(dir, 'n.vsix'));
      };
      const expectName = () =>
        expect(withoutLocation(contributedViews())).toEqual([
          {id: 'brcode.web', name: 'Pet Panel', type: 'webview', extensionId: 'brcode.brcode-noop'},
        ]);

      test('install localizes nested contributes.views names', async () => {
        await installLocalized();
        expectName();
      });

      test('backfill localizes view names from package.nls.json', async () => {
        await installLocalized();
        await storageSet('extensions.contributes', {}, 'app');
        registerExtensions();
        await backfillContributes();
        expectName();
      });

      test('backfill re-reads a stored entry that still has a placeholder', async () => {
        await installLocalized();
        const stale = {publisher: 'brcode', name: 'brcode-noop', contributes: placeholders};
        await storageSet('extensions.contributes', {'brcode.brcode-noop': stale}, 'app');
        registerExtensions();
        await backfillContributes();
        expectName();
      });
    });
  });
});

test('localizeManifest replaces whole-string placeholders deeply', () => {
  const nls = {a: 'Alpha', b: 'Beta', n: 3, w: {message: 'Wrapped', comment: ['x']}};
  expect(
    localizeManifest(
      {
        wrapped: '%w%',
        title: '%a%',
        contributes: {views: [{name: '%b%', other: 'x %a% y'}, {name: '%missing%'}], flag: true, count: 2},
        bad: '%n%',
      },
      nls,
    ),
  ).toEqual({
    wrapped: 'Wrapped',
    title: 'Alpha',
    contributes: {views: [{name: 'Beta', other: 'x %a% y'}, {name: '%missing%'}], flag: true, count: 2},
    bad: '%n%',
  });
});

test('readManifestCommands localizes titles and skips malformed entries', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brx-cmd-'));
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({contributes: {commands: [{command: 'a.new', title: '%new%'}, {command: 'a.obj', title: {value: 'New Chat'}}, {title: 'No id'}, 'junk']}}),
  );
  fs.writeFileSync(path.join(dir, 'package.nls.json'), JSON.stringify({new: 'New Session'}));
  const ext = {id: 'p.a', version: '1', name: 'A', enablement: 'enabled' as const, location: `file://${dir}`};
  expect(await readManifestCommands(ext)).toEqual([
    {command: 'a.new', title: 'New Session'},
    {command: 'a.obj', title: 'New Chat'},
  ]);
  expect(await readManifestCommands({...ext, location: `file://${dir}/missing`})).toEqual([]);
});

test('readManifestCommands works for an extension without package.nls.json, which the device reads as null', async () => {
  const {posixReadText} = jest.requireMock('../../../specs/NativeBRCoreFS').default;
  const manifest = JSON.stringify({contributes: {commands: [{command: 'a.tab', title: 'Open in New Tab'}]}});
  posixReadText.mockImplementationOnce(async () => manifest).mockImplementationOnce(async () => null);
  const ext = {id: 'p.a', version: '1', name: 'A', enablement: 'enabled' as const, location: 'file:///ext/a'};
  expect(await readManifestCommands(ext)).toEqual([{command: 'a.tab', title: 'Open in New Tab'}]);
});

test('readTitleActions pairs editor title buttons with their command titles and conditions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brx-title-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({contributes: {
    commands: [{command: 'a.yes', title: '%yes%'}, {command: 'a.open', title: 'Open'}],
    menus: {'editor/title': [{command: 'a.yes', when: 'a.pending'}, {command: 'a.open'}, {command: 'a.unknown'}, {submenu: 's'}]},
  }}));
  fs.writeFileSync(path.join(dir, 'package.nls.json'), JSON.stringify({yes: 'Accept'}));
  const ext = {id: 'p.a', version: '1', name: 'A', enablement: 'enabled' as const, location: `file://${dir}`};
  expect(await readTitleActions(ext)).toEqual([
    {command: 'a.yes', title: 'Accept', when: 'a.pending'},
    {command: 'a.open', title: 'Open'},
  ]);
});
