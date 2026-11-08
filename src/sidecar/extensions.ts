/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Extension scan for the sidecar (U8): filesDir/extensions -> IExtensionDescription rows,
// localized with the vendor NLS helper and given the vendor implicit activation events.

import * as fs from 'fs';
import * as path from 'path';
import {URI} from '../../vendor/vscode/src/vs/base/common/uri.js';
import {addToValueTree} from '../../vendor/vscode/src/vs/platform/configuration/common/configuration.js';
import {localizeManifest} from '../../vendor/vscode/src/vs/platform/extensionManagement/common/extensionNls.js';
import {ImplicitActivationEvents} from '../../vendor/vscode/src/vs/platform/extensionManagement/common/implicitActivationEvents.js';

type Json = Record<string, any>;

export type ScanDTO = {extensionsDir: string; disabledExtensionIds: string[]; trusted: boolean};

// The generators the workbench registers with each extension point, for the points BRcode keeps.
const each = (prefix: string, key: string) => (list: readonly any[]) =>
  list.flatMap(row => (row && typeof row[key] === 'string' ? [`${prefix}:${row[key]}`] : []));
ImplicitActivationEvents.register('commands', each('onCommand', 'command'));
ImplicitActivationEvents.register('languages', each('onLanguage', 'id'));
ImplicitActivationEvents.register('customEditors', each('onCustomEditor', 'viewType'));
ImplicitActivationEvents.register('views', (bags: readonly any[]) =>
  bags.flatMap(bag => Object.values(bag ?? {}).flatMap(list => each('onView', 'id')(Array.isArray(list) ? list : []))),
);

const nlsLogger = {warn: () => undefined, error: () => undefined} as never;

export function scanExtensions(dto: ScanDTO): {runnable: Json[]; restricted: string[]} {
  const disabled = new Set(dto.disabledExtensionIds.map(id => id.toLowerCase()));
  const runnable: Json[] = [];
  const restricted: string[] = [];
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dto.extensionsDir).sort();
  } catch {
    // no extensions installed yet
  }
  for (const entry of entries) {
    if (entry.startsWith('.')) {
      continue; // .staging-* from a VSIX install in progress
    }
    const location = path.join(dto.extensionsDir, entry);
    let pkg: Json;
    try {
      pkg = JSON.parse(fs.readFileSync(path.join(location, 'package.json'), 'utf8'));
    } catch {
      continue;
    }
    // Same id rule as src/host/vsix-unpack.js, so a disabled id always matches.
    if (typeof pkg.name !== 'string' || (pkg.publisher !== undefined && !(typeof pkg.publisher === 'string' && /^[\w.-]+$/.test(pkg.publisher)))) {
      continue;
    }
    const publisher = pkg.publisher || 'brcode';
    const id = `${publisher}.${pkg.name}`;
    if (disabled.has(id.toLowerCase())) {
      continue;
    }
    const version = typeof pkg.version === 'string' ? pkg.version : '0.0.0';
    const prev = runnable.findIndex(e => e.identifier._lower === id.toLowerCase());
    // ponytail: numeric compare, not full semver (pre-release tags); commit already removes old dirs.
    if (prev >= 0 && String(runnable[prev].version).localeCompare(version, undefined, {numeric: true}) >= 0) {
      continue;
    }
    if (prev >= 0) {
      runnable.splice(prev, 1);
    }
    if (!dto.trusted && pkg.main) {
      restricted.push(id);
      continue;
    }
    try {
      // ponytail: English placeholders only; package.nls.<locale>.json fallback is deferred.
      localizeManifest(nlsLogger, pkg as never, JSON.parse(fs.readFileSync(path.join(location, 'package.nls.json'), 'utf8')));
    } catch {
      // no package.nls.json
    }
    const desc: Json = {
      ...pkg,
      publisher,
      version,
      engines: pkg.engines ?? {vscode: '*'},
      identifier: {value: id, _lower: id.toLowerCase()},
      extensionLocation: URI.file(location).toJSON(),
      isBuiltin: false,
      isUserBuiltin: false,
      isUnderDevelopment: false,
      targetPlatform: 'undefined',
      preRelease: false,
    };
    desc.activationEvents = ImplicitActivationEvents.readActivationEvents(desc as never);
    runnable.push(desc);
  }
  return {runnable, restricted};
}

export function contributedCommands(runnable: Json[]): Array<{id: string; title: string; extensionId: string}> {
  const out: Array<{id: string; title: string; extensionId: string}> = [];
  for (const ext of runnable) {
    const list = ext.contributes?.commands;
    for (const raw of Array.isArray(list) ? list : []) {
      const title = text(raw?.title);
      if (typeof raw?.command === 'string' && title) {
        const category = text(raw.category);
        out.push({id: raw.command, title: category ? `${category}: ${title}` : title, extensionId: ext.identifier.value});
      }
    }
  }
  return out;
}

/** localizeManifest turns a translated title into {value, original}. */
function text(raw: unknown): string | undefined {
  return typeof raw === 'string' ? raw : typeof (raw as Json)?.value === 'string' ? (raw as Json).value : undefined;
}

export function activationEventsOf(runnable: Json[]): Record<string, string[]> {
  return Object.fromEntries(runnable.map(e => [e.identifier.value, e.activationEvents as string[]]));
}

/** The defaults layer from contributes.configuration (the user and workspace layers stay empty). */
export function configurationDefaults(runnable: Json[]): {contents: Json; keys: string[]; overrides: []} {
  const contents: Json = {};
  const keys: string[] = [];
  for (const ext of runnable) {
    const raw = ext.contributes?.configuration;
    for (const section of Array.isArray(raw) ? raw : raw ? [raw] : []) {
      for (const [key, schema] of Object.entries(section?.properties ?? {})) {
        if (schema && typeof schema === 'object' && 'default' in schema) {
          addToValueTree(contents, key, (schema as Json).default, () => undefined);
          keys.push(key);
        }
      }
    }
  }
  return {contents, keys, overrides: []};
}
