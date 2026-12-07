/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {asFileUri} from '../core/files';
import {getServices} from '../core/instantiation';
import {
  contributeConfigurationDefaults as contributeCoreDefaults,
  reloadUserSettings as reloadCoreUserSettings,
  userSettingsFile,
  IConfigurationService,
  type ConfigScope,
  type Json,
  type StorageScope,
} from '../core/configuration';

export type {ConfigScope, Json, StorageScope};

export function getConfiguration(section?: string, scope?: ConfigScope): Json {
  return getServices().get(IConfigurationService).getConfiguration(section, scope);
}

const listeners = new Set<() => void>();

export function onConfigurationChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function updateConfiguration(
  key: string,
  value: Json,
  scope: ConfigScope,
): Promise<void> {
  await getServices().get(IConfigurationService).updateConfiguration(key, value, scope);
  listeners.forEach(listener => listener());
}

/** file:// uri of the user settings file; '' when this build has no user data path. */
export function userSettingsUri(): string {
  const file = userSettingsFile();
  return file ? asFileUri(file) : '';
}

/** The user settings file was edited as a document: re-read it and tell the listeners. */
export async function reloadUserSettings(): Promise<void> {
  await reloadCoreUserSettings();
  listeners.forEach(listener => listener());
}

export function storageGet(key: string, scope: StorageScope): Json | null {
  return getServices().get(IConfigurationService).storageGet(key, scope);
}

export function storageSet(
  key: string,
  value: Json,
  scope: StorageScope,
): Promise<void> {
  return getServices().get(IConfigurationService).storageSet(key, value, scope);
}

export function contributeConfigurationDefaults(properties: {
  [key: string]: {default?: Json};
}): void {
  contributeCoreDefaults(properties);
}

export function toFontMessage(size: number): {type: 'font'; size: number} {
  return {type: 'font', size};
}
