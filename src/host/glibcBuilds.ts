/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {contributeCommand} from './commands';
import {getConfiguration, updateConfiguration} from './configuration';
import {requireConsent} from './consent';
import {buildLabel, type BuildOption} from './buildVariants';

export const BUILD_OVERRIDES_KEY = 'brcode.glibc.buildOverrides';
export const RESET_BUILDS_COMMAND_ID = 'brcode.glibc.resetBuilds';
const PROBE_MS = 5000;
const MAX_PROBES = 12;

/** The user's pick for one download of one extension; the extension host applies it (scripts/eh-caller.cjs). */
export type BuildOverride = {extensionId: string; from: string; to: string};
export type FoundBuild = BuildOption & {label: ReturnType<typeof buildLabel>};

export function getBuildOverrides(): BuildOverride[] {
  let value;
  try {
    value = getConfiguration(BUILD_OVERRIDES_KEY, 'user');
  } catch {
    value = undefined; // services not booted yet
  }
  return (Array.isArray(value) ? value : []).filter(
    (r): r is BuildOverride => typeof (r as BuildOverride)?.extensionId === 'string' && typeof (r as BuildOverride).from === 'string' && typeof (r as BuildOverride).to === 'string',
  );
}

export async function addBuildOverride(rule: BuildOverride): Promise<void> {
  const others = getBuildOverrides().filter(r => !(r.extensionId.toLowerCase() === rule.extensionId.toLowerCase() && r.from === rule.from));
  await updateConfiguration(BUILD_OVERRIDES_KEY, [...others, rule], 'user');
}

export function clearBuildOverrides(): Promise<void> {
  return updateConfiguration(BUILD_OVERRIDES_KEY, undefined, 'user');
}

async function exists(url: string, method: 'HEAD' | 'GET'): Promise<boolean> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PROBE_MS);
  try {
    const res = await fetch(url, {method, signal: abort.signal, headers: method === 'GET' ? {Range: 'bytes=0-0'} : {}});
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    abort.abort(); // a GET that ignores Range must not stream the whole file
  }
}

/** The options whose URL answers: HEAD first, then a one byte GET for servers that refuse HEAD. Needs the marketplace network consent. */
export async function probeBuilds(options: BuildOption[]): Promise<FoundBuild[]> {
  const found = await Promise.all(
    options.slice(0, MAX_PROBES).map(async o => {
      try {
        requireConsent('marketplace', o.to);
      } catch {
        return undefined;
      }
      return (await exists(o.to, 'HEAD')) || (await exists(o.to, 'GET')) ? {...o, label: buildLabel(o.to)} : undefined;
    }),
  );
  return found.filter((b): b is FoundBuild => !!b);
}

/** Drops every pick and restarts the extension host, which reads the rules at start. */
export async function resetBuildOverrides(): Promise<void> {
  await clearBuildOverrides();
  await (require('./extHost') as typeof import('./extHost')).restartExtHost();
}

export function registerGlibcBuilds(): void {
  contributeCommand({id: RESET_BUILDS_COMMAND_ID, title: 'BRcode: Reset build overrides'}, resetBuildOverrides);
}
