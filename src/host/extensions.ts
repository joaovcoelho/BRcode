/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand} from '../core/commands';
import {contributeConfigurationDefaults} from '../core/configuration';
import {asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {capabilities} from './app';
import {storageGet, storageSet} from './configuration';
import {extHostDirs} from '../core/extHost';
import type {CompletionDTO} from '../ui/monaco/protocol';
import {deltaExtHost, isExtensionActivated, restartExtHost} from './extHost';

export type ExtensionId = string;

export type ExtensionDTO = {
  id: ExtensionId;
  version: string;
  name: string;
  enablement: 'enabled' | 'disabled';
  location: string;
  /** Has a `main`: runs code with BRcode's access (install-time warning). */
  hasCode?: boolean;
  /** Registry build installed from the marketplace (for example alpine-arm64); absent for a VSIX install. */
  targetPlatform?: string;
  /** Play edition: cannot work without native code its package held (see needsNative). */
  needsNative?: boolean;
};

export type ExtensionErrorCode = 'CorruptVsix' | 'Foreign' | 'Cancelled' | 'NotInstalled' | 'Network' | 'IdMismatch';

/** Runs src/host/vsix-unpack.js with these args (Node on device; tests inject one). */
export type VsixRunner = (args: string[]) => Promise<{stdout: string; stderr: string; exitCode: number}>;

type Json = import('../core/configuration').Json;
type Snippets = Array<{language: string; items: CompletionDTO[]}>;

/** TERMS.md section 4, shown before installing an extension that runs code. */
export const EXTENSION_CODE_WARNING =
  "This extension runs code with the same access BRcode has on your device, including your opened folders and the network. Installing and using extensions and third-party code is at your sole responsibility. The authors of BRcode do not review, endorse or control third-party extensions or packages, and have no liability for anything they do. Prefer sources and publishers you trust: a trusted extension can be compromised in an update.";

// KTD22: one registry for filesDir/extensions, shared by every workspace (app storage).
const ENABLEMENT_KEY = 'extensions.enablement';
const INSTALLED_KEY = 'extensions.installed';
const SNIPPETS_KEY = 'extensions.snippets';
const CONTRIBUTES_KEY = 'extensions.contributes';
// Ids an install on this phone found to need a native program: the Marketplace marks them after an uninstall too.
const NATIVE_KEY = 'extensions.native';
const listeners = new Set<() => void>();
const extraLang = new Map<string, string>();
type ContributedView = {id: string; name: string; type: 'webview' | 'tree'; extensionId: string; location?: string; when?: string};
const views: ContributedView[] = [];
const customPatterns: string[] = [];
let installed: ExtensionDTO[] = [];
// Ids of NATIVE_KEY, kept in memory: rows ask while they are drawn.
let remembered = new Set<string>();
let runner: VsixRunner | undefined;

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

function extError(code: ExtensionErrorCode, message: string): Error & {code: ExtensionErrorCode} {
  const err = new Error(message) as Error & {code: ExtensionErrorCode};
  err.name = code;
  err.code = code;
  return err;
}

export function subscribeExtensions(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setVsixRunner(run: VsixRunner | undefined): void {
  runner = run;
}

export function listExtensions(): ExtensionDTO[] {
  return installed.map(row => ({...row, enablement: enablementOf(row.id)}));
}

export function listDisabledExtensionIds(): string[] {
  return listExtensions()
    .filter(row => row.enablement === 'disabled')
    .map(row => row.id);
}

export function contributedLanguage(name: string): string | undefined {
  const i = name.lastIndexOf('.');
  if (i < 0 || i === name.length - 1) {
    return undefined;
  }
  return extraLang.get(name.slice(i).toLowerCase()) ?? extraLang.get(name.slice(i + 1).toLowerCase());
}

// VS Code's built-in view containers (vs/workbench/common/views.ts ids) and where viewsContainers places the rest.
const BUILT_IN_CONTAINERS: {[id: string]: string} = {
  explorer: 'Side bar · Explorer',
  scm: 'Side bar · Source Control',
  debug: 'Side bar · Run and Debug',
  test: 'Side bar · Testing',
  remote: 'Side bar · Remote',
};
const CONTAINER_AREAS: {[key: string]: string} = {activitybar: 'Side bar', panel: 'Panel', secondarySidebar: 'Secondary side bar'};

/** "Side bar · Codex": the area and title of the container a manifest puts a view in. */
function viewLocation(container: string, containers: unknown): string | undefined {
  if (BUILT_IN_CONTAINERS[container]) {
    return BUILT_IN_CONTAINERS[container];
  }
  if (!isObj(containers)) {
    return undefined;
  }
  for (const [area, list] of Object.entries(containers)) {
    const found = Array.isArray(list) ? list.find(c => isObj(c) && c.id === container) : undefined;
    if (isObj(found)) {
      const label = CONTAINER_AREAS[area] ?? area;
      // An unlocalized %key% title says nothing to the user.
      return typeof found.title === 'string' && !found.title.startsWith('%') ? `${label} · ${found.title}` : label;
    }
  }
  return undefined;
}

export function contributedViews(): ContributedView[] {
  return views.map(row => ({...row}));
}

export function customEditorPatterns(): string[] {
  return [...customPatterns];
}

/** contributes.snippets of the enabled extensions for this language (all when it is unknown). */
export function extensionSnippets(languageId?: string): CompletionDTO[] {
  const bag = snippetBag();
  const out: CompletionDTO[] = [];
  for (const row of listExtensions()) {
    if (row.enablement !== 'enabled') {
      continue;
    }
    for (const file of bag[row.id] ?? []) {
      if (!languageId || !file.language || file.language === languageId) {
        out.push(...file.items);
      }
    }
  }
  return out;
}

/** The system document picker; resolves a copy under filesDir/extensions that install then deletes. */
export async function pickVsix(): Promise<string> {
  await swept;
  return require('../../specs/NativeBRCoreFS').default.pickDocument(extensionsDirAbs());
}

// Extensions that download their program after the install, so their package shows nothing.
export const ANTIGRAVITY_ID = 'google.google-antigravity';

/**
 * Play edition only (the full one runs these programs): the extension is known to need a native
 * program, by its identifier or from an install on this phone.
 */
export function needsNative(id: ExtensionId): boolean {
  if (capabilities().loader) {
    return false;
  }
  const key = id.toLowerCase();
  const row = installed.find(r => r.id.toLowerCase() === key);
  return key === ANTIGRAVITY_ID || (row ? !!row.needsNative : remembered.has(key));
}

function readRemembered(): Set<string> {
  const raw = storageGet(NATIVE_KEY, 'app');
  return new Set(Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []);
}

/**
 * Unpacks with Node into filesDir/extensions and adds it to the running host with no restart.
 * `confirm` sees an extension with a `main` while it is only staged; false discards the staging dir.
 * `expectedId` (U8b: the registry id the user chose) must equal the manifest's publisher.name.
 */
export async function installExtension(
  vsixPath: string,
  confirm?: (ext: ExtensionDTO) => Promise<boolean>,
  expectedId?: string,
  targetPlatform?: string,
): Promise<ExtensionDTO> {
  const vsixAbs = toAbs(vsixPath);
  const destRoot = extensionsDirAbs();
  const posixRoot = getPublishedIdentity()?.posixRoot;
  if (!under(vsixAbs, destRoot) && !(posixRoot && under(vsixAbs, toAbs(posixRoot)))) {
    throw extError('Foreign', 'the VSIX must be in the workspace or picked with Install from VSIX');
  }
  const res = await runVsix(['install', vsixAbs, destRoot]);
  let out: {id: string; version: string; dir: string; staging: string; manifest: Record<string, unknown>; snippets: Array<{language: string; text: string}>; needsNative?: boolean};
  try {
    out = JSON.parse(res.stdout);
  } catch {
    throw extError('CorruptVsix', 'corrupt vsix: unreadable unpack result');
  }
  if (expectedId && out.id.toLowerCase() !== expectedId.toLowerCase()) {
    await runVsix(['remove', destRoot, out.staging]);
    throw extError('IdMismatch', `the downloaded VSIX is ${out.id}, not ${expectedId}`);
  }
  const pkg = out.manifest;
  const dto: ExtensionDTO = {
    id: out.id,
    version: out.version,
    name: typeof pkg.displayName === 'string' ? pkg.displayName : typeof pkg.name === 'string' ? pkg.name : out.id,
    enablement: 'enabled',
    location: asFileUri(`${destRoot}/${out.dir}`),
    hasCode: typeof pkg.main === 'string',
    targetPlatform,
    ...(out.needsNative ? {needsNative: true} : {}),
  };
  // Staged in a dot dir the sidecar never scans; only a confirmed install replaces what is on disk.
  if (dto.hasCode && confirm && !(await confirm({...dto}))) {
    await runVsix(['remove', destRoot, out.staging]);
    throw extError('Cancelled', 'install cancelled');
  }
  await runVsix(['commit', destRoot, out.staging, out.dir]);
  const {parseSnippetFile} = require('./snippets') as typeof import('./snippets');
  const snippets = snippetBag();
  snippets[out.id] = out.snippets.map(f => ({language: f.language, items: parseSnippetFile(f.text)}));
  installed = installed.filter(row => row.id !== dto.id).concat(dto);
  const bag = enablementBag();
  delete bag[dto.id];
  const contributes = contributesBag();
  contributes[out.id] = {publisher: pkg.publisher, name: pkg.name, contributes: pkg.contributes ?? {}};
  const key = dto.id.toLowerCase();
  if (dto.needsNative) {
    remembered.add(key);
  } else {
    remembered.delete(key);
  }
  await Promise.all([
    storageSet(NATIVE_KEY, [...remembered], 'app'),
    storageSet(SNIPPETS_KEY, snippets, 'app'),
    storageSet(ENABLEMENT_KEY, bag, 'app'),
    storageSet(INSTALLED_KEY, installed, 'app'),
    storageSet(CONTRIBUTES_KEY, contributes as Json, 'app'),
  ]);
  reapplyContributes();
  await applyToHost(dto.id);
  notify();
  return {...dto};
}

/** U8b: a registry VSIX downloaded by Node next to the extensions (installExtension deletes it). */
export async function downloadVsix(
  url: string,
  name: string,
  onProgress?: (received: number, total: number) => void,
): Promise<{path: string; sha256: string}> {
  if (!/^[\w.-]+$/.test(name)) {
    throw extError('CorruptVsix', `bad download name ${name}`);
  }
  const file = `.download-${name}.vsix`;
  const abs = `${extensionsDirAbs()}/${file}`;
  // vsix-unpack.js rewrites "<received> <total>" next to the download every 500 ms.
  const poll =
    onProgress &&
    setInterval(() => {
      readText(`${abs}.progress`).then(text => {
        const [received, total] = (text ?? '').split(' ').map(Number);
        if (received > 0) {
          onProgress(received, total || 0);
        }
      }, () => {});
    }, 1000);
  try {
    const res = await runVsix(['download', url, extensionsDirAbs(), file]);
    return {path: abs, sha256: String(JSON.parse(res.stdout).sha256)};
  } catch (err) {
    // A killed download (execFile's backstop) leaves both files behind; Node removes them otherwise.
    await runVsix(['remove', extensionsDirAbs(), file]).catch(() => {});
    await runVsix(['remove', extensionsDirAbs(), `${file}.progress`]).catch(() => {});
    throw err;
  } finally {
    if (poll) {
      clearInterval(poll);
    }
  }
}

function readText(path: string): Promise<string | null> {
  try {
    return require('../../specs/NativeBRCoreFS').default.posixReadText(path);
  } catch (err) {
    return Promise.reject(err);
  }
}

// VS Code matches /^readme(\.txt|\.md|)$/i (extensionManagementService.ts); with no directory listing
// here, the usual spellings are tried in order.
const README_NAMES = ['README.md', 'readme.md', 'Readme.md', 'README', 'readme', 'README.txt', 'readme.txt'];

async function firstOf(reads: Promise<string | null>[]): Promise<string | null> {
  for (const text of await Promise.all(reads)) {
    if (text !== null) {
      return text;
    }
  }
  return null;
}

/** Description (package.json) and README of an installed extension; empty when missing. */
export async function readInstalledInfo(ext: ExtensionDTO): Promise<{description: string; readme: string}> {
  const dir = toAbs(ext.location);
  const read = (name: string) => readText(`${dir}/${name}`).catch(() => null);
  const [pkg, readme] = await Promise.all([read('package.json'), firstOf(README_NAMES.map(read))]);
  return {description: parseManifest(pkg, dir).description, readme: readme ?? ''};
}

function parseManifest(pkg: string | null, dir: string): RowInfo {
  let manifest: {description?: unknown; icon?: unknown; categories?: unknown} = {};
  try {
    manifest = JSON.parse(pkg ?? '');
  } catch {
    // no readable manifest: no description, no icon
  }
  const {description: d, icon, categories} = manifest;
  return {
    // A %key% placeholder is localized in package.nls.json: not shown.
    description: typeof d === 'string' && !d.startsWith('%') ? d : '',
    icon: typeof icon === 'string' && icon && !icon.includes('..') ? asFileUri(`${dir}/${icon.replace(/^\.?\//, '')}`) : '',
    categories: Array.isArray(categories) ? categories.filter((c): c is string => typeof c === 'string') : [],
  };
}

export type RowInfo = {description: string; icon: string; categories: string[]};

/** What an Installed row shows beyond the stored entry: manifest description, icon (a file URI, or '') and categories. */
export async function readRowInfo(ext: ExtensionDTO): Promise<RowInfo> {
  const dir = toAbs(ext.location);
  return parseManifest(await readText(`${dir}/package.json`).catch(() => null), dir);
}

/** contributes.commands of an installed extension, titles localized from package.nls.json; empty when unreadable. */
export async function readManifestCommands(ext: ExtensionDTO): Promise<{command: string; title: string}[]> {
  return commandsOf(await readContributes(ext));
}

function commandsOf({commands}: Record<string, unknown>): {command: string; title: string}[] {
  const out: {command: string; title: string}[] = [];
  for (const c of Array.isArray(commands) ? commands : []) {
    // A title is a string or {value, original}.
    const title = isObj(c) && isObj(c.title) ? c.title.value : isObj(c) ? c.title : undefined;
    if (isObj(c) && typeof c.command === 'string' && typeof title === 'string') {
      out.push({command: c.command, title});
    }
  }
  return out;
}

/** "New issue" of the extension's GitHub repository (`bugs` or `repository` of its package.json), or undefined. */
export async function readIssueUrl(ext: ExtensionDTO): Promise<string | undefined> {
  const manifest = await readManifest(toAbs(ext.location)).catch((): Record<string, unknown> => ({}));
  for (const field of [manifest.bugs, manifest.repository]) {
    const url = String((isObj(field) ? field.url : field) ?? '');
    const repo = /(?:github\.com[/:]|^github:|^(?=[\w.-]+\/[\w.-]+$))([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/.exec(url);
    if (repo) {
      return `https://github.com/${repo[1]}/${repo[2]}/issues/new`;
    }
  }
  return undefined;
}

export type TitleAction = {command: string; title: string; when?: string};

/** The buttons an extension puts in the title bar of an editor (contributes.menus "editor/title"), in manifest order. */
export async function readTitleActions(ext: ExtensionDTO): Promise<TitleAction[]> {
  const contributes = await readContributes(ext);
  const commands = commandsOf(contributes);
  const entries = isObj(contributes.menus) ? contributes.menus['editor/title'] : undefined;
  return (Array.isArray(entries) ? entries : []).flatMap(entry => {
    const command = isObj(entry) ? commands.find(c => c.command === entry.command) : undefined;
    return command ? [{...command, ...(typeof entry.when === 'string' ? {when: entry.when} : {})}] : [];
  });
}

async function readContributes(ext: ExtensionDTO): Promise<Record<string, unknown>> {
  try {
    const manifest = await readManifest(toAbs(ext.location));
    return isObj(manifest.contributes) ? manifest.contributes : {};
  } catch {
    return {};
  }
}

/** package.json with its %key% strings in English; rejects when it cannot be read. */
async function readManifest(dir: string): Promise<Record<string, unknown>> {
  const raw = JSON.parse((await readText(`${dir}/package.json`)) ?? '');
  let nls: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse((await readText(`${dir}/package.nls.json`)) ?? '');
    nls = isObj(parsed) ? parsed : {};
  } catch {
    // no English strings file: keep the placeholders
  }
  return localizeManifest(raw, nls) as Record<string, unknown>;
}

export async function discardDownload(path: string): Promise<void> {
  await runVsix(['remove', extensionsDirAbs(), path.slice(path.lastIndexOf('/') + 1)]);
}

export async function setEnablement(
  id: ExtensionId,
  enablement: 'enabled' | 'disabled',
): Promise<void> {
  const bag = enablementBag();
  bag[id] = enablement;
  await storageSet(ENABLEMENT_KEY, bag, 'app');
  reapplyContributes();
  await applyToHost(id);
  notify();
}

export async function uninstallExtension(id: ExtensionId): Promise<void> {
  const row = installed.find(r => r.id === id);
  if (!row) {
    throw extError('NotInstalled', `${id} is not installed`);
  }
  const destRoot = extensionsDirAbs();
  const dir = toAbs(row.location).slice(destRoot.length + 1);
  await runVsix(['remove', destRoot, dir]);
  installed = installed.filter(r => r.id !== id);
  const bag = enablementBag();
  delete bag[id];
  const snippets = snippetBag();
  delete snippets[id];
  const contributes = contributesBag();
  delete contributes[id];
  await Promise.all([
    storageSet(SNIPPETS_KEY, snippets, 'app'),
    storageSet(ENABLEMENT_KEY, bag, 'app'),
    storageSet(INSTALLED_KEY, installed, 'app'),
    storageSet(CONTRIBUTES_KEY, contributes as Json, 'app'),
  ]);
  reapplyContributes();
  await applyToHost(id);
  notify();
}

/** KTD27: vendor code cannot unload an activated extension, so that restarts the host. */
async function applyToHost(id: ExtensionId): Promise<void> {
  if (isExtensionActivated(id)) {
    await restartExtHost();
  } else {
    deltaExtHost(listDisabledExtensionIds());
  }
}

export function registerExtensions(): void {
  installed = readInstalled();
  remembered = readRemembered();
  reapplyContributes();
  bindCommand('workbench.extensions.action.refresh', async () => listExtensions());
  bindCommand('workbench.extensions.action.installVSIX', async args => {
    const path = Array.isArray(args) ? args[0] : undefined;
    if (typeof path !== 'string' || !path.trim()) {
      return undefined;
    }
    return installExtension(path.trim());
  });
  void backfillContributes().catch(() => {});
  swept = sweepStaging().catch(() => {});
}

// The boot sweep deletes .staging-*, .download-* and .picked-*: anything that creates one waits for it.
let swept: Promise<void> = Promise.resolve();

/**
 * At boot no install can still be waiting on its confirm, so staged unzips, downloads and picked
 * copies are leftovers of an app killed mid-install (each can be hundreds of MB).
 */
export async function sweepStaging(): Promise<void> {
  await runVsix(['sweep', extensionsDirAbs()]);
}

function reapplyContributes(): void {
  extraLang.clear();
  views.splice(0, views.length);
  customPatterns.splice(0, customPatterns.length);
  const bag = contributesBag();
  for (const row of installed) {
    if (enablementOf(row.id) !== 'disabled' && bag[row.id]) {
      applyContributes(bag[row.id]);
    }
  }
}

/** Replaces every string that is exactly %key% with nls[key] (a string or {message}), anywhere in the manifest. */
export function localizeManifest(value: unknown, nls: Record<string, unknown>): unknown {
  if (typeof value === 'string') {
    const m = /^%([^%]+)%$/.exec(value);
    const msg = m ? nls[m[1]] : undefined;
    const text = isObj(msg) ? msg.message : msg;
    return typeof text === 'string' ? text : value;
  }
  if (Array.isArray(value)) {
    return value.map(v => localizeManifest(v, nls));
  }
  if (isObj(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, localizeManifest(v, nls)]));
  }
  return value;
}

let backfilling: Promise<void> | undefined;

/**
 * Extensions stored without contributions, or with unlocalized %key% strings: read their package.json again.
 * A call while one runs shares it, so it resolves only once the contributions are applied.
 */
export function backfillContributes(): Promise<void> {
  backfilling ??= runBackfill().finally(() => (backfilling = undefined));
  return backfilling;
}

async function runBackfill(): Promise<void> {
  const stored = contributesBag();
  const found: {[id: string]: Record<string, unknown>} = {};
  for (const dto of installed) {
    if (stored[dto.id] && !/"%[^"%]+%"/.test(JSON.stringify(stored[dto.id]))) {
      continue;
    }
    try {
      const pkg = await readManifest(toAbs(dto.location));
      found[dto.id] = {publisher: pkg.publisher, name: pkg.name, contributes: pkg.contributes ?? {}};
    } catch {
      // unreadable manifest: leave it without contributions
    }
  }
  // Re-read after the awaits: an install, reinstall or uninstall meanwhile wrote the bag; keep its entries.
  const bag = contributesBag();
  const ids = Object.keys(found).filter(
    id => installed.some(row => row.id === id) && JSON.stringify(bag[id]) === JSON.stringify(stored[id]),
  );
  ids.forEach(id => (bag[id] = found[id]));
  if (ids.length) {
    await storageSet(CONTRIBUTES_KEY, bag as Json, 'app');
    reapplyContributes();
    notify();
  }
}

export function applyContributes(pkg: Record<string, unknown>): void {
  const contributes = isObj(pkg.contributes) ? pkg.contributes : {};
  const configuration = contributes.configuration;
  const properties = configProperties(configuration);
  if (properties) {
    contributeConfigurationDefaults(properties);
  }
  const languages = contributes.languages;
  if (Array.isArray(languages)) {
    for (const raw of languages) {
      if (!isObj(raw) || typeof raw.id !== 'string' || !Array.isArray(raw.extensions)) {
        continue;
      }
      for (const ext of raw.extensions) {
        if (typeof ext === 'string') {
          extraLang.set(ext.toLowerCase(), raw.id);
        }
      }
    }
  }
  const viewBags = contributes.views;
  const extensionId =
    typeof pkg.publisher === 'string' && typeof pkg.name === 'string' ? `${pkg.publisher}.${pkg.name}` : '';
  if (isObj(viewBags)) {
    for (const [container, list] of Object.entries(viewBags)) {
      if (!Array.isArray(list)) {
        continue;
      }
      const location = viewLocation(container, contributes.viewsContainers);
      for (const raw of list) {
        if (isObj(raw) && typeof raw.id === 'string' && typeof raw.name === 'string') {
          views.push({id: raw.id, name: raw.name, type: raw.type === 'webview' ? 'webview' : 'tree', extensionId, location, ...(typeof raw.when === 'string' ? {when: raw.when} : {})});
        }
      }
    }
  }
  const customEditors = contributes.customEditors;
  if (Array.isArray(customEditors)) {
    for (const raw of customEditors) {
      if (!isObj(raw) || !Array.isArray(raw.selector)) {
        continue;
      }
      for (const sel of raw.selector) {
        if (isObj(sel) && typeof sel.filenamePattern === 'string') {
          customPatterns.push(sel.filenamePattern);
        }
      }
    }
  }
}

function configProperties(raw: unknown): {[key: string]: {default?: import('../core/configuration').Json}} | undefined {
  if (isObj(raw) && isObj(raw.properties)) {
    return raw.properties as {[key: string]: {default?: import('../core/configuration').Json}};
  }
  if (Array.isArray(raw)) {
    const merged: {[key: string]: {default?: import('../core/configuration').Json}} = {};
    for (const row of raw) {
      if (isObj(row) && isObj(row.properties)) {
        Object.assign(merged, row.properties);
      }
    }
    return merged;
  }
  return undefined;
}

// Unzipping a 230 MB agent extension (openai.chatgpt) takes tens of seconds on a phone.
const VSIX_TIMEOUT_MS = 2 * 60 * 1000;
const DOWNLOAD_BACKSTOP_MS = 10 * 60 * 1000 + 30 * 1000;

async function runVsix(args: string[]): Promise<{stdout: string; stderr: string; exitCode: number}> {
  if (args[0] !== 'sweep') {
    await swept;
  }
  let res;
  if (runner) {
    res = await runner(args);
  } else {
    const proc = loadProc();
    const node = await proc.which('node');
    // Downloads stop themselves (vsix-unpack.js: 20 s stall, too slow, or 10 min); this is the backstop.
    const ms = args[0] === 'download' ? DOWNLOAD_BACKSTOP_MS : VSIX_TIMEOUT_MS;
    res = await proc.execFile(node, [sibling(node, 'vsix-unpack.js'), ...args], extensionsDirAbs(), ms);
  }
  if (res.exitCode === 4) {
    throw extError('Network', `Download failed: ${res.stderr.trim().replace(/^NETWORK:\s*/, '')}`);
  }
  if (res.exitCode !== 0) {
    const reason = res.stderr.trim().replace(/^CORRUPT_VSIX:\s*/, '');
    throw extError('CorruptVsix', `corrupt vsix: ${reason || `exit ${res.exitCode}`}`);
  }
  return res;
}

function snippetBag(): {[id: string]: Snippets} {
  const raw = storageGet(SNIPPETS_KEY, 'app');
  return isObj(raw) ? (raw as unknown as {[id: string]: Snippets}) : {};
}

function contributesBag(): {[id: string]: Record<string, unknown>} {
  const raw = storageGet(CONTRIBUTES_KEY, 'app');
  return isObj(raw) ? (raw as unknown as {[id: string]: Record<string, unknown>}) : {};
}

function readInstalled(): ExtensionDTO[] {
  const raw = storageGet(INSTALLED_KEY, 'app');
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: ExtensionDTO[] = [];
  for (const row of raw) {
    if (!isObj(row) || typeof row.id !== 'string') {
      continue;
    }
    out.push({
      id: row.id,
      version: typeof row.version === 'string' ? row.version : '0.0.0',
      name: typeof row.name === 'string' ? row.name : row.id,
      enablement: enablementOf(row.id),
      location: typeof row.location === 'string' ? row.location : '',
      hasCode: row.hasCode === true,
      ...(row.needsNative === true ? {needsNative: true} : {}),
    });
  }
  return out;
}

function enablementBag(): {[id: string]: string} {
  const raw = storageGet(ENABLEMENT_KEY, 'app');
  return isObj(raw) ? (raw as {[id: string]: string}) : {};
}

function enablementOf(id: string): 'enabled' | 'disabled' {
  return enablementBag()[id] === 'disabled' ? 'disabled' : 'enabled';
}

/** KTD22: filesDir/extensions, shared by every workspace and never mirrored to the SAF folder. */
function extensionsDirAbs(): string {
  return extHostDirs().extensionsDir;
}

function under(abs: string, root: string): boolean {
  const a = abs.replace(/\/+$/, '');
  const b = root.replace(/\/+$/, '');
  return a === b || a.startsWith(`${b}/`);
}

function sibling(execPath: string, name: string): string {
  const cut = Math.max(execPath.lastIndexOf('/'), execPath.lastIndexOf('\\'));
  return cut < 0 ? name : `${execPath.slice(0, cut)}/${name}`;
}

function isObj(v: unknown): v is {[key: string]: unknown} {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function loadProc(): {
  which(name: string): Promise<string>;
  execFile(
    file: string,
    args: readonly string[],
    cwd: string,
    timeoutMs: number,
  ): Promise<{stdout: string; stderr: string; exitCode: number}>;
} {
  return require('../../specs/NativeBRCoreProc').default;
}
