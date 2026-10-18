/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bindCommand, contributeCommand} from '../core/commands';
import {contributeConfigurationDefaults} from '../core/configuration';
import {asFileUri, toAbs} from '../core/files';
import {getPublishedIdentity} from '../core/workspace';
import {storageGet, storageSet} from './configuration';
import {extHostDirs} from '../core/extHost';
import {invokeMainThread, startExtHost, stopExtHost} from './extHost';

export type ExtensionId = string;

export type ExtensionDTO = {
  id: ExtensionId;
  version: string;
  name: string;
  enablement: 'enabled' | 'disabled';
  location: string;
};

export type VsixUnpack = (
  vsixAbs: string,
  destAbs: string,
) => Promise<Record<string, unknown>>;

const ENABLEMENT_KEY = 'extensions.enablement';
const INSTALLED_KEY = 'extensions.installed';
const listeners = new Set<() => void>();
const extraLang = new Map<string, string>();
const views: Array<{id: string; name: string}> = [];
const customPatterns: string[] = [];
let installed: ExtensionDTO[] = [];
let unpackAdapter: VsixUnpack | undefined;

function notify(): void {
  for (const fn of listeners) {
    fn();
  }
}

export function subscribeExtensions(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setVsixUnpack(unpack: VsixUnpack | undefined): void {
  unpackAdapter = unpack;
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

export function contributedViews(): Array<{id: string; name: string}> {
  return views.map(row => ({...row}));
}

export function customEditorPatterns(): string[] {
  return [...customPatterns];
}

export async function installExtension(vsixPath: string): Promise<ExtensionDTO> {
  const identity = getPublishedIdentity();
  if (!identity) {
    throw new Error('no workspace');
  }
  const vsixAbs = toAbs(vsixPath);
  const destRoot = extensionsDirAbs();
  if (!under(vsixAbs, toAbs(identity.posixRoot)) && !unpackAdapter) {
    throw new Error('FOREIGN');
  }
  const staging = `${destRoot}/.staging-${Date.now()}`;
  try {
    const pkg = await runUnpack(vsixAbs, staging);
    const id = extensionId(pkg);
    const version = typeof pkg.version === 'string' ? pkg.version : '0.0.0';
    const locationAbs = `${destRoot}/${id}-${version}`;
    if (!under(locationAbs, destRoot)) {
      throw new Error('FOREIGN');
    }
    await runUnpack(vsixAbs, locationAbs);
    const dto: ExtensionDTO = {
      id,
      version,
      name: displayName(pkg, id),
      enablement: 'enabled',
      location: asFileUri(locationAbs),
    };
    upsert(dto);
    applyContributes(pkg);
    persist();
    notify();
    return {...dto};
  } catch (err) {
    throw err instanceof Error ? err : new Error(String(err));
  }
}

export async function setEnablement(
  id: ExtensionId,
  enablement: 'enabled' | 'disabled',
): Promise<void> {
  const bag = enablementBag();
  bag[id] = enablement;
  await storageSet(ENABLEMENT_KEY, bag, 'workspace');
  notify();
}

export async function reloadExtensions(): Promise<void> {
  const identity = getPublishedIdentity();
  await stopExtHost();
  if (!identity) {
    return;
  }
  await startExtHost({
    posixRoot: identity.posixRoot,
    extensionsDir: asFileUri(extensionsDirAbs()),
    disabledExtensionIds: listDisabledExtensionIds(),
  });
}

export function registerExtensions(): void {
  installed = readInstalled();
  extraLang.clear();
  views.splice(0, views.length);
  customPatterns.splice(0, customPatterns.length);
  bindCommand('workbench.extensions.action.refresh', async () => listExtensions());
  bindCommand('workbench.extensions.action.installVSIX', async args => {
    const path = Array.isArray(args) ? args[0] : undefined;
    if (typeof path !== 'string' || !path.trim()) {
      return undefined;
    }
    return installExtension(path.trim());
  });
}

export function applyContributes(pkg: Record<string, unknown>): void {
  const contributes = isObj(pkg.contributes) ? pkg.contributes : {};
  const commands = contributes.commands;
  if (Array.isArray(commands)) {
    for (const raw of commands) {
      if (!isObj(raw) || typeof raw.command !== 'string' || typeof raw.title !== 'string') {
        continue;
      }
      const cmd = {
        id: raw.command,
        title: raw.title,
        ...(typeof raw.category === 'string' ? {category: raw.category} : {}),
      };
      contributeCommand(cmd, async () =>
        invokeMainThread('executeContributedCommand', cmd.id),
      );
    }
  }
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
  if (isObj(viewBags)) {
    for (const list of Object.values(viewBags)) {
      if (!Array.isArray(list)) {
        continue;
      }
      for (const raw of list) {
        if (isObj(raw) && typeof raw.id === 'string' && typeof raw.name === 'string') {
          views.push({id: raw.id, name: raw.name});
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

async function runUnpack(vsixAbs: string, destAbs: string): Promise<Record<string, unknown>> {
  if (unpackAdapter) {
    return unpackAdapter(vsixAbs, destAbs);
  }
  const proc = loadProc();
  const node = await proc.which('node');
  const script = sibling(node, 'vsix-unpack.js');
  const result = await proc.execFile(node, [script, vsixAbs, destAbs], destAbs);
  if (result.exitCode !== 0) {
    throw new Error(result.stderr.trim() || 'vsix unpack failed');
  }
  try {
    return JSON.parse(result.stdout) as Record<string, unknown>;
  } catch {
    throw new Error('corrupt vsix');
  }
}

function upsert(dto: ExtensionDTO): void {
  installed = installed.filter(row => row.id !== dto.id).concat(dto);
}

function persist(): void {
  storageSet(INSTALLED_KEY, installed, 'workspace').catch(() => undefined);
}

function readInstalled(): ExtensionDTO[] {
  const raw = storageGet(INSTALLED_KEY, 'workspace');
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
    });
  }
  return out;
}

function enablementBag(): {[id: string]: string} {
  const raw = storageGet(ENABLEMENT_KEY, 'workspace');
  return isObj(raw) ? (raw as {[id: string]: string}) : {};
}

function enablementOf(id: string): 'enabled' | 'disabled' {
  return enablementBag()[id] === 'disabled' ? 'disabled' : 'enabled';
}

/** KTD22: filesDir/extensions, shared by every workspace and never mirrored to the SAF folder. */
function extensionsDirAbs(): string {
  return extHostDirs().extensionsDir;
}

function extensionId(pkg: Record<string, unknown>): string {
  if (typeof pkg.name === 'string' && pkg.name.includes('.')) {
    return pkg.name;
  }
  if (typeof pkg.publisher === 'string' && typeof pkg.name === 'string') {
    return `${pkg.publisher}.${pkg.name}`;
  }
  return typeof pkg.name === 'string' ? `brcode.${pkg.name}` : 'brcode.unknown';
}

function displayName(pkg: Record<string, unknown>, id: string): string {
  if (typeof pkg.displayName === 'string') {
    return pkg.displayName;
  }
  if (typeof pkg.name === 'string') {
    return pkg.name;
  }
  return id;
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
  ): Promise<{stdout: string; stderr: string; exitCode: number}>;
} {
  return require('../../specs/NativeBRCoreProc').default;
}
