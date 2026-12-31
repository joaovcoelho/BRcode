/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// U8b against recorded Open VSX responses (fixtures/openvsx, prettier 12.4.0) and our brcode.*
// fixtures published at https://dl.test, which the test VSIX runner maps to a local HTTP server, then
// downloaded and unpacked by the real vsix-unpack.js.
// No live registry request and no third-party install.

import {execFile} from 'child_process';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import type {AddressInfo} from 'net';
import * as os from 'os';
import * as path from 'path';
import {bootServices, disposeServices} from '../../core';
import {registerCommands} from '../../core/commands';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {registerExtHost} from '../../core/extHost';
import {registerWorkspace} from '../../core/workspace';
import {resetCapabilities} from '../app';
import {executeCommand, listCommands} from '../commands';
import {getConfiguration, updateConfiguration} from '../configuration';
import {listExtensions, registerExtensions, setVsixRunner, type ExtensionDTO} from '../extensions';
import {
  CONSENT_KEY,
  DEFAULT_REGISTRY,
  REGISTRY_KEY,
  checkUpdates,
  getMarketplaceDetail,
  muslBuildVersion,
  installFromMarketplace,
  marketplaceConsent,
  pickPlatform,
  registerMarketplace,
  registryUrl,
  searchMarketplace,
  subscribeConsent,
} from '../marketplace';
import {buildVsix} from './fixtures/vsix';

const mockFiles = fs.mkdtempSync(path.join(os.tmpdir(), 'brm-'));

jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {getLastTreeUri: jest.fn(() => ''), hasPersistedPermission: jest.fn(() => false), posixRoot: jest.fn(() => mockFiles)},
}));
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {
    capabilities: jest.fn(() => ({loader: true, abi: 'arm64-v8a'})),
    appDirs: jest.fn(() => ({appRoot: mockFiles, extensionsPath: `${mockFiles}/extensions`, userDataPath: `${mockFiles}/user`})),
  },
}));
jest.mock('../../../specs/NativeBRCoreProc', () => ({__esModule: true, default: {which: jest.fn(async () => process.execPath)}}));

const ROOT = path.resolve(__dirname, '../../..');
const FIXTURES = path.join(ROOT, 'src/host/__tests__/fixtures');
const OVSX = path.join(FIXTURES, 'openvsx');
const EXT_DIR = `${mockFiles}/extensions`;
const REG = 'https://registry.test';
const DL = 'https://dl.test';
const PRETTIER = JSON.parse(fs.readFileSync(path.join(OVSX, 'esbenp.prettier-vscode.json'), 'utf8'));
const SEARCH = JSON.parse(fs.readFileSync(path.join(OVSX, 'search-prettier.json'), 'utf8'));
const README = fs.readFileSync(path.join(OVSX, 'readme-prettier.md'), 'utf8');
const browse = (name: string) => JSON.parse(fs.readFileSync(path.join(OVSX, `browse-${name}.json`), 'utf8'));
const VSIX = {
  'brcode.brcode-snippets': buildVsix(path.join(FIXTURES, 'brcode-snippets-fixture')),
  'brcode.brcode-noop': buildVsix(path.join(FIXTURES, 'brcode-noop')),
  // Listed as brcode.brcode-other, but its manifest says brcode.brcode-noop.
  'brcode.brcode-other': buildVsix(path.join(FIXTURES, 'brcode-noop')),
};
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const config = new Map<string, string>();
let server: http.Server;
let local = '';
let published: {[id: string]: string} = {};
let modes: string[] = [];
let fetchMock: jest.Mock;

/** Open VSX metadata for one of our fixtures, its VSIX on the local server. */
function fixtureMeta(id: keyof typeof VSIX, verified: boolean) {
  const [namespace, name] = id.split('.');
  return {
    namespace,
    name,
    version: '0.0.1',
    verified,
    license: 'MIT',
    files: {download: `${DL}/${id}.vsix`, sha256: `${REG}/sha/${id}`},
    allVersions: {latest: '', '0.0.1': ''},
  };
}

function respond(body: unknown, status = 200) {
  return {ok: status < 400, status, json: async () => body, text: async () => String(body)};
}

function route(url: string) {
  if (url.startsWith(`${REG}/api/-/search?query=&`)) {
    const sort = /sortBy=(\w+)/.exec(url)![1] === 'downloadCount' ? 'downloads' : 'relevance';
    return respond(browse(`${sort}-${/offset=(\d+)/.exec(url)![1]}`));
  }
  if (url.startsWith(`${REG}/api/-/search?`)) {
    return respond(SEARCH);
  }
  if (url === `${REG}/api/esbenp/prettier-vscode`) {
    return respond(PRETTIER);
  }
  if (url === PRETTIER.files.readme) {
    return respond(README);
  }
  const m = /\/api\/(brcode)\/([\w-]+)$/.exec(url) ?? [];
  if (m[1]) {
    return respond(fixtureMeta(`brcode.${m[2]}` as keyof typeof VSIX, false));
  }
  const s = /\/sha\/(.+)$/.exec(url);
  if (s) {
    return respond(`${published[s[1]]}  ${s[1]}.vsix\n`);
  }
  return respond('not found', 404);
}

async function allow(): Promise<void> {
  await updateConfiguration(CONSENT_KEY, 'allow', 'user');
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    // /stall sends 10 of 1000 bytes and goes quiet; /trickle keeps sending a byte every 50 ms.
    if (req.url === '/stall.vsix' || req.url === '/trickle.vsix') {
      res.writeHead(200, {'content-length': 1000});
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.write(Buffer.alloc(10));
      const tick = req.url === '/trickle.vsix' && setInterval(() => res.write(Buffer.alloc(1)), 50);
      res.on('close', () => tick && clearInterval(tick));
      return;
    }
    const id = (req.url ?? '').slice(1).replace(/\.vsix$/, '') as keyof typeof VSIX;
    res.writeHead(VSIX[id] ? 200 : 404);
    res.end(VSIX[id] ?? '');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
  fs.rmSync(mockFiles, {recursive: true, force: true});
});

beforeEach(async () => {
  config.clear();
  fs.rmSync(EXT_DIR, {recursive: true, force: true});
  fs.mkdirSync(EXT_DIR, {recursive: true});
  disposeServices();
  bootServices();
  registerWorkspace();
  registerCommands();
  registerConfiguration({fs: memoryFs(config), userDataPath: `${mockFiles}/user`, posixRoot: mockFiles});
  registerExtHost();
  registerExtensions();
  registerMarketplace();
  await updateConfiguration(REGISTRY_KEY, REG, 'user');
  published = Object.fromEntries(Object.entries(VSIX).map(([id, b]) => [id, sha(b)]));
  modes = [];
  setVsixRunner(args => {
    modes.push(args[0]);
    return new Promise(resolve =>
      execFile(
        process.execPath,
        [path.join(ROOT, 'src/host/vsix-unpack.js'), ...args.map(a => a.replace(DL, local))],
        {env: {...process.env, BRCODE_DL_STALL_MS: '300', BRCODE_DL_GRACE_MS: '900'}},
        (err, stdout, stderr) =>
        resolve({stdout, stderr, exitCode: err ? Number(err.code) || 1 : 0}),
      ),
    );
  });
  fetchMock = jest.fn(async (url: string) => route(url));
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  setVsixRunner(undefined);
  disposeServices();
  jest.restoreAllMocks();
});

test('the registry is open-vsx.org unless the setting overrides it', async () => {
  expect(registryUrl()).toBe(REG);
  await updateConfiguration(REGISTRY_KEY, '', 'user');
  expect(registryUrl()).toBe(DEFAULT_REGISTRY);
  expect(DEFAULT_REGISTRY).toBe('https://open-vsx.org');
});

test('search maps an Open VSX response to rows with icon, name, publisher, downloads and verified', async () => {
  await allow();
  const {rows, total} = await searchMarketplace('prettier');
  expect(fetchMock).toHaveBeenCalledWith(`${REG}/api/-/search?query=prettier&size=20&offset=0&sortBy=relevance&sortOrder=desc`);
  expect(total).toBe(SEARCH.totalSize);
  expect(rows[0]).toEqual({
    id: 'esbenp.prettier-vscode',
    name: 'Prettier - Code formatter',
    publisher: 'esbenp',
    version: '12.4.0',
    description: 'Code formatter using prettier',
    downloads: SEARCH.extensions[0].downloadCount,
    reviews: 0,
    verified: true,
    iconUrl: 'https://open-vsx.org/api/esbenp/prettier-vscode/12.4.0/file/icon.png',
  });
  expect(rows.map(r => r.id)).toEqual(['esbenp.prettier-vscode', 'prettier.prettier-vscode', 'rvest.vs-code-prettier-eslint']);
});

test('an empty query browses every extension with the total count and ratings', async () => {
  await allow();
  const page = await searchMarketplace('');
  expect(fetchMock).toHaveBeenCalledWith(`${REG}/api/-/search?query=&size=20&offset=0&sortBy=relevance&sortOrder=desc`);
  expect(page.total).toBe(19828);
  expect(page.rows).toHaveLength(20);
  expect(page.rows[0]).toMatchObject({id: 'meta.pyrefly', rating: 4.5, reviews: 8, verified: expect.any(Boolean)});
});

test('a sort change and the next page map to sortBy, sortOrder and offset', async () => {
  await allow();
  const byDownloads = await searchMarketplace('', {sortBy: 'downloadCount', sortOrder: 'asc'});
  expect(fetchMock).toHaveBeenLastCalledWith(`${REG}/api/-/search?query=&size=20&offset=0&sortBy=downloadCount&sortOrder=asc`);
  expect(byDownloads.rows.map(r => r.id)).toEqual(browse('downloads-0').extensions.map((e: {namespace: string; name: string}) => `${e.namespace}.${e.name}`));
  const next = await searchMarketplace('', {offset: 20});
  expect(fetchMock).toHaveBeenLastCalledWith(`${REG}/api/-/search?query=&size=20&offset=20&sortBy=relevance&sortOrder=desc`);
  expect(next.rows[0].id).toBe('openai.chatgpt');
});

test('a detail response maps README, version and license', async () => {
  await allow();
  const d = await getMarketplaceDetail('esbenp.prettier-vscode');
  expect(d).toMatchObject({version: '12.4.0', license: 'MIT', publisher: 'Prettier', verified: true});
  expect(d.readme.startsWith('# Prettier Formatter for Visual Studio Code')).toBe(true);
});

test('a matching sha256 calls the U8 install path once; a snippets-only extension shows no warning', async () => {
  await allow();
  const confirm = jest.fn(async () => true);
  const ext = await installFromMarketplace('brcode.brcode-snippets', confirm);
  expect(ext).toMatchObject({id: 'brcode.brcode-snippets', version: '0.0.1', hasCode: false});
  expect(modes).toEqual(['download', 'install', 'commit']);
  expect(confirm).not.toHaveBeenCalled();
  expect(listExtensions().map(e => e.id)).toEqual(['brcode.brcode-snippets']);
  expect(fs.readdirSync(EXT_DIR)).toEqual(['brcode.brcode-snippets-0.0.1']);
});

test('an extension with a main shows the warning (with the unverified flag) before install', async () => {
  await allow();
  const seen: string[][] = [];
  const confirm = jest.fn(async (_ext: ExtensionDTO, _verified: boolean) => {
    seen.push(fs.readdirSync(EXT_DIR));
    return false;
  });
  await expect(installFromMarketplace('brcode.brcode-noop', confirm)).rejects.toMatchObject({code: 'Cancelled'});
  expect(confirm).toHaveBeenCalledWith(expect.objectContaining({id: 'brcode.brcode-noop', hasCode: true}), false);
  expect(seen[0]).toEqual([expect.stringMatching(/^\.staging-/)]);
  expect(fs.readdirSync(EXT_DIR)).toEqual([]);
});

test('a mismatching sha256 deletes the download, installs nothing and returns a typed error', async () => {
  await allow();
  published['brcode.brcode-snippets'] = '0'.repeat(64);
  await expect(installFromMarketplace('brcode.brcode-snippets')).rejects.toMatchObject({code: 'Sha256Mismatch'});
  expect(modes).toEqual(['download', 'remove']);
  expect(fs.readdirSync(EXT_DIR)).toEqual([]);
  expect(listExtensions()).toEqual([]);
});

test('a stalled or too slow download stops with a Network error and leaves no files', async () => {
  await allow();
  for (const [file, says] of [['stall', 'no data arrived'], ['trickle', 'too slow']]) {
    fetchMock.mockImplementationOnce(async () =>
      respond({...fixtureMeta('brcode.brcode-snippets', false), files: {download: `${DL}/${file}.vsix`, sha256: `${REG}/sha/brcode.brcode-snippets`}}),
    );
    await expect(installFromMarketplace('brcode.brcode-snippets')).rejects.toMatchObject({code: 'Network', message: expect.stringContaining(says)});
    expect(fs.readdirSync(EXT_DIR)).toEqual([]);
  }
});

test('offline or an HTTP failure is a typed Network error', async () => {
  await allow();
  fetchMock.mockImplementationOnce(async () => {
    throw new TypeError('Network request failed');
  });
  await expect(searchMarketplace('prettier')).rejects.toMatchObject({code: 'Network'});
  fetchMock.mockImplementationOnce(async () => respond('busy', 503));
  await expect(getMarketplaceDetail('esbenp.prettier-vscode')).rejects.toMatchObject({code: 'Network', message: expect.stringContaining('503')});
  fetchMock.mockImplementationOnce(async () => respond({...fixtureMeta('brcode.brcode-snippets', false), files: {download: `${DL}/missing.vsix`, sha256: `${REG}/sha/brcode.brcode-snippets`}}));
  await expect(installFromMarketplace('brcode.brcode-snippets')).rejects.toMatchObject({code: 'Network'});
  expect(fs.readdirSync(EXT_DIR)).toEqual([]);
});

test.each(['ask', 'deny'])('with consent %s no request is made', async consent => {
  if (consent === 'deny') {
    await updateConfiguration(CONSENT_KEY, 'deny', 'user');
  }
  await expect(searchMarketplace('prettier')).rejects.toMatchObject({code: 'NoConsent'});
  await expect(getMarketplaceDetail('esbenp.prettier-vscode')).rejects.toMatchObject({code: 'NoConsent'});
  await expect(installFromMarketplace('brcode.brcode-snippets')).rejects.toMatchObject({code: 'NoConsent'});
  const installed: ExtensionDTO = {id: 'esbenp.prettier-vscode', version: '12.3.0', name: 'Prettier', enablement: 'enabled', location: ''};
  expect(await checkUpdates([installed])).toEqual({});
  expect(fetchMock).not.toHaveBeenCalled();
  expect(modes).toEqual([]);
  expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('[mkt] GET'));
});

test('an installed extension with a newer registry version gets an update; the same version none', async () => {
  await allow();
  const row = (version: string): ExtensionDTO => ({id: 'esbenp.prettier-vscode', version, name: 'Prettier', enablement: 'enabled', location: ''});
  expect(await checkUpdates([row('12.3.0')])).toEqual({'esbenp.prettier-vscode': '12.4.0'});
  expect(await checkUpdates([row('12.4.0')])).toEqual({});
  // Not in the registry (404): no update and no error.
  expect(await checkUpdates([{...row('0.0.1'), id: 'someone.not-there'}])).toEqual({});
});

test('a VSIX whose manifest id differs from the chosen one is refused after the sha256 check', async () => {
  await allow();
  await expect(installFromMarketplace('brcode.brcode-other')).rejects.toMatchObject({
    code: 'IdMismatch',
    message: expect.stringContaining('brcode.brcode-noop'),
  });
  expect(modes).toEqual(['download', 'install', 'remove']);
  expect(fs.readdirSync(EXT_DIR)).toEqual([]);
  expect(listExtensions()).toEqual([]);
});

describe('pickPlatform', () => {
  const ext = (targetPlatform: string, others: string[]) => ({
    version: '1.0.0',
    targetPlatform,
    allTargetPlatformVersions: [
      {version: '1.0.0', targetPlatforms: [targetPlatform, ...others]},
      {version: '0.9.0', targetPlatforms: ['alpine-arm64']},
    ],
  });

  test('alpine-arm64 wins over universal and linux-arm64', () => {
    expect(pickPlatform(ext('linux-arm64', ['alpine-arm64', 'universal']))).toEqual({platform: 'alpine-arm64', separate: true});
    expect(pickPlatform(ext('alpine-arm64', ['linux-arm64']))).toEqual({platform: 'alpine-arm64', separate: false});
  });

  test('without alpine, universal is taken, also when the default download is another platform', () => {
    expect(pickPlatform(ext('universal', []))).toEqual({platform: 'universal', separate: false});
    expect(pickPlatform(ext('linux-arm64', ['universal']))).toEqual({platform: 'universal', separate: true});
    expect(pickPlatform({version: '1.0.0'})).toEqual({platform: 'universal', separate: false});
  });

  test('with only linux-arm64 the default download stays and names its platform; an older alpine build does not count', () => {
    expect(pickPlatform(ext('linux-arm64', ['linux-x64']))).toEqual({platform: 'linux-arm64', separate: false});
  });

  test('a web build is never picked: it has no node main', () => {
    const picked = pickPlatform({version: '1.0.0', targetPlatform: 'linux-arm64', downloads: {web: 'w', 'linux-arm64': 'l'}});
    expect(picked).toEqual({platform: 'linux-arm64', separate: false});
  });

  test('the downloads map counts as well', () => {
    expect(pickPlatform({targetPlatform: 'linux-arm64', downloads: {'linux-arm64': 'u', 'alpine-arm64': 'v'}}).platform).toBe('alpine-arm64');
  });
});

test('the play page knows when only per-platform builds exist; the full one does not say (US1-AC2)', async () => {
  const {capabilities} = jest.requireMock('../../../specs/NativeBRCoreApp').default;
  const only = (platforms: string[]) => ({...PRETTIER, targetPlatform: platforms[0], allTargetPlatformVersions: [], downloads: Object.fromEntries(platforms.map(p => [p, 'u'])), files: {}});
  const ask = async (platforms: string[], loader: boolean) => {
    resetCapabilities();
    capabilities.mockReturnValueOnce({loader, abi: 'arm64-v8a'});
    fetchMock.mockImplementationOnce(async () => respond(only(platforms)));
    return (await getMarketplaceDetail('esbenp.prettier-vscode')).platformOnly;
  };
  await allow();
  expect(await ask(['alpine-arm64', 'linux-arm64'], false)).toBe(true);
  expect(await ask(['alpine-arm64', 'universal'], false)).toBe(false);
  expect(await ask(['alpine-arm64', 'web'], false)).toBe(false);
  expect(await ask(['alpine-arm64'], true)).toBe(false);
  resetCapabilities();
});

test('play takes the universal or web build before alpine-arm64, full does not', () => {
  const raw = (downloads: string[]) => ({targetPlatform: 'alpine-arm64', downloads: Object.fromEntries(downloads.map(p => [p, 'u']))});
  expect(pickPlatform(raw(['alpine-arm64', 'web', 'universal']), true).platform).toBe('universal');
  expect(pickPlatform(raw(['alpine-arm64', 'web']), true).platform).toBe('web');
  expect(pickPlatform(raw(['alpine-arm64', 'linux-arm64']), true).platform).toBe('alpine-arm64');
  expect(pickPlatform(raw(['alpine-arm64', 'universal']))).toEqual({platform: 'alpine-arm64', separate: false});
});

test('an extension with an alpine-arm64 build installs that file, not the default one', async () => {
  await allow();
  fetchMock.mockImplementationOnce(async () =>
    respond({
      ...fixtureMeta('brcode.brcode-other', false),
      targetPlatform: 'linux-arm64',
      files: {download: `${DL}/missing.vsix`, sha256: `${REG}/sha/missing`},
      allTargetPlatformVersions: [{version: '0.0.1', targetPlatforms: ['linux-arm64', 'alpine-arm64']}],
    }),
  );
  fetchMock.mockImplementationOnce(async () => respond(fixtureMeta('brcode.brcode-snippets', false)));
  await installFromMarketplace('brcode.brcode-snippets');
  expect(fetchMock.mock.calls.map(c => String(c[0])).slice(0, 2)).toEqual([
    `${REG}/api/brcode/brcode-snippets`,
    `${REG}/api/brcode/brcode-snippets/alpine-arm64`,
  ]);
  expect(listExtensions().map(e => e.id)).toEqual(['brcode.brcode-snippets']);
  expect(listExtensions()[0].targetPlatform).toBe('alpine-arm64');
});

describe('checkUpdates and the installed platform', () => {
  const installed = (targetPlatform?: string): ExtensionDTO => ({
    id: 'esbenp.prettier-vscode',
    version: '12.3.0',
    name: 'Prettier',
    enablement: 'enabled',
    location: '',
    targetPlatform,
  });
  const latest = (platforms: string[]) =>
    respond({...PRETTIER, targetPlatform: 'linux-arm64', downloads: Object.fromEntries(['linux-arm64', ...platforms].map(p => [p, 'u']))});

  test('an alpine-arm64 install is not offered an update that has no alpine-arm64 build', async () => {
    await allow();
    fetchMock.mockImplementationOnce(async () => latest([]));
    expect(await checkUpdates([installed('alpine-arm64')])).toEqual({});
  });

  test('an alpine-arm64 install is offered an update that has an alpine-arm64 build', async () => {
    await allow();
    fetchMock.mockImplementationOnce(async () => latest(['alpine-arm64']));
    expect(await checkUpdates([installed('alpine-arm64')])).toEqual({'esbenp.prettier-vscode': '12.4.0'});
  });

  test('other installs are offered the update as before', async () => {
    await allow();
    fetchMock.mockImplementationOnce(async () => latest([]));
    expect(await checkUpdates([installed('universal')])).toEqual({'esbenp.prettier-vscode': '12.4.0'});
    fetchMock.mockImplementationOnce(async () => latest([]));
    expect(await checkUpdates([installed()])).toEqual({'esbenp.prettier-vscode': '12.4.0'});
  });
});

test('muslBuildVersion reads the registry metadata', async () => {
  await allow();
  expect(await muslBuildVersion('brcode.brcode-snippets')).toBeNull();
  fetchMock.mockImplementationOnce(async () => respond({...fixtureMeta('brcode.brcode-snippets', false), targetPlatform: 'linux-arm64', downloads: {'alpine-arm64': 'u'}}));
  expect(await muslBuildVersion('brcode.brcode-snippets')).toBe('0.0.1');
});

test('the palette commands change consent at once and notify the view', async () => {
  const seen = jest.fn();
  const off = subscribeConsent(() => seen(marketplaceConsent()));
  expect(listCommands().map(c => c.title)).toEqual(
    expect.arrayContaining(['Marketplace: Allow Network Access', 'Marketplace: Stay Offline']),
  );
  await executeCommand('brcode.marketplace.stayOffline');
  expect(marketplaceConsent()).toBe('deny');
  await executeCommand('brcode.marketplace.allowNetwork');
  expect(marketplaceConsent()).toBe('allow');
  expect(seen.mock.calls).toEqual([['deny'], ['allow']]);
  off();
  await searchMarketplace('prettier');
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test('a workspace settings file grants no consent and swaps no registry', async () => {
  await updateConfiguration(CONSENT_KEY, 'allow', 'workspace');
  await updateConfiguration(REGISTRY_KEY, 'https://evil.test', 'workspace');
  expect(getConfiguration(CONSENT_KEY)).toBe('allow'); // the merged view would allow
  expect(marketplaceConsent()).toBe('ask');
  expect(registryUrl()).toBe(REG);
  await expect(searchMarketplace('prettier')).rejects.toMatchObject({code: 'NoConsent'});
  await updateConfiguration(CONSENT_KEY, 'deny', 'user');
  expect(marketplaceConsent()).toBe('deny');
  await allow();
  await searchMarketplace('prettier');
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/registry\.test\//));
  expect(fetchMock).not.toHaveBeenCalledWith(expect.stringContaining('evil.test'));
});

test('a non-https registry, sha256, README or download URL is refused before any request', async () => {
  await allow();
  await updateConfiguration(REGISTRY_KEY, 'http://registry.test', 'user');
  await expect(searchMarketplace('prettier')).rejects.toMatchObject({code: 'Insecure'});
  expect(fetchMock).not.toHaveBeenCalled();
  await updateConfiguration(REGISTRY_KEY, REG, 'user');
  const meta = (files: {[k: string]: string}) => async () => respond({...fixtureMeta('brcode.brcode-snippets', false), files});
  fetchMock.mockImplementationOnce(meta({download: `${DL}/brcode.brcode-snippets.vsix`, sha256: 'http://registry.test/sha/x'}));
  await expect(installFromMarketplace('brcode.brcode-snippets')).rejects.toMatchObject({code: 'Insecure'});
  fetchMock.mockImplementationOnce(meta({download: `${local}/brcode.brcode-snippets.vsix`, sha256: `${REG}/sha/brcode.brcode-snippets`}));
  await expect(installFromMarketplace('brcode.brcode-snippets')).rejects.toMatchObject({code: 'Insecure'});
  fetchMock.mockImplementationOnce(async () => respond({...PRETTIER, files: {...PRETTIER.files, readme: 'http://open-vsx.org/readme'}}));
  await expect(getMarketplaceDetail('esbenp.prettier-vscode')).rejects.toMatchObject({code: 'Insecure'});
  expect(modes).toEqual([]);
  expect(fetchMock.mock.calls.map(c => String(c[0])).filter(u => !u.startsWith('https://'))).toEqual([]);
});
