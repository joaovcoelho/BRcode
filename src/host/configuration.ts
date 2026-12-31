/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {asFileUri, toAbs} from '../core/files';
import {getServices} from '../core/instantiation';
import {
  contributeConfigurationDefaults as contributeCoreDefaults,
  readUserSettingsText as readCoreUserSettings,
  writeUserSettingsText as writeCoreUserSettings,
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
  value: Json | undefined,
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

function segments(uri: string): string[] {
  return toAbs(uri.replace(/^file:\/\//i, 'file://'))
    .split('/')
    .filter(part => part !== '' && part !== '.');
}

/** A `..` segment cannot be resolved here, so it counts as a match: the caller refuses. */
export function isUserSettingsUri(uri: string): boolean {
  const file = userSettingsFile();
  if (file === '') {
    return false;
  }
  const parts = segments(uri);
  return parts.includes('..') || parts.join('/') === segments(file).join('/');
}

/** The sidecar must never see this file (API keys, terminal env): its requests and document events stop here. */
export function refuseUserSettings(uri: string): void {
  if (isUserSettingsUri(uri)) {
    throw new Error('user settings are not available to extensions');
  }
}

/** App-only open path of "Edit in settings.json": exactly this file, never through FileService. */
export function readUserSettings(): string {
  return readCoreUserSettings();
}

/** Saves the settings.json editor text and tells the listeners, as an update does. */
export async function writeUserSettings(text: string): Promise<void> {
  await writeCoreUserSettings(text);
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

contributeConfigurationDefaults({
  'brcode.keyboard.openOn': {default: 'doubleTap'},
  'brcode.extraKeys.layout': {default: null},
  'brcode.extraKeys.background': {default: '#0f1f14'},
  'brcode.extraKeys.foreground': {default: '#9cf29c'},
  'sessions.keepAwakeWhileWorking': {default: 'whenPluggedIn'},
  'chat.notifyWindowOnConfirmation': {default: 'windowNotFocused'},
  'chat.notifyWindowOnResponseReceived': {default: 'windowNotFocused'},
});

export function toFontMessage(size: number): {type: 'font'; size: number} {
  return {type: 'font', size};
}
