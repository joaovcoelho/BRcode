/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {AgentWork, KeepAwake} from './agentActivity';
import {getConfiguration} from './configuration';

function loadApp(): {
  clipboard(text?: string): string;
  share(title: string, text: string): Promise<void>;
  openExternal(url: string, inApp: boolean): Promise<void>;
  moveTaskToBack(): void;
  setLightNavigationBar(light: boolean): void;
  setStartColor(color: string): void;
  haptic?(kind: string): void;
  setAgentWork?(work: string): boolean;
  takeNotificationAction?(): string | null;
  lastExit?(): string | null;
} {
  return require('../../specs/NativeBRCoreApp').default;
}

export function clipboard(text?: string): string {
  return loadApp().clipboard(text);
}

export async function share(title: string, text: string): Promise<void> {
  await loadApp().share(title, text);
}

const EXTERNAL_URL = /^(https?|mailto):/i;

/** Only web and mail links: any other scheme could start an arbitrary app through an Android intent. */
export async function openExternal(url: string, inApp = openLinksInApp(url)): Promise<void> {
  if (!EXTERNAL_URL.test(url)) {
    throw new Error(`openExternal: '${url.split(':')[0]}' links are not allowed`);
  }
  await loadApp().openExternal(url, inApp);
}

// A plain VIEW intent lets the Play Store app take its own links; a Custom Tab would show the web page.
const APP_LINK = /^https:\/\/play\.google\.com\//i;

/** brcode.openLinks: web links open in a Custom Tab unless set to "browser"; mail links always go to the mail app. */
function openLinksInApp(url: string): boolean {
  if (APP_LINK.test(url)) {
    return false;
  }
  try {
    return getConfiguration('brcode.openLinks') !== 'browser';
  } catch {
    return true;
  }
}

export function moveTaskToBack(): void {
  loadApp().moveTaskToBack();
}

export function setLightNavigationBar(light: boolean): void {
  loadApp().setLightNavigationBar(light);
}

/** The window's colour until the app draws, on this start and the next ones. */
export function setStartColor(color: string): void {
  loadApp().setStartColor(color);
}

/** A short system haptic. Feedback only: a native build without it, or no activity, does nothing. */
export function haptic(kind: 'longPress' | 'confirm' | 'reject'): void {
  try {
    loadApp().haptic?.(kind);
  } catch {
    // no native module (tests) or an older native build
  }
}

/** JSON from the native side, else null: an older build, no module, or nothing to say. */
function nativeJson<T>(read: () => string | null | undefined): T | null {
  try {
    const text = read();
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}

export function setAgentWork(work: AgentWork): void {
  try {
    loadApp().setAgentWork?.(JSON.stringify(work));
  } catch {
    // no native module (tests) or an older native build
  }
}

export type NotificationAction = {kind: 'openSession'; key: string} | {kind: 'stop'} | {kind: 'keepAwakeOnBattery'} | {kind: 'onlyWhileCharging'};

export const takeNotificationAction = () => nativeJson<NotificationAction>(() => loadApp().takeNotificationAction?.());

export const lastExit = () => nativeJson<{reason?: unknown; at?: unknown}>(() => loadApp().lastExit?.());

export const KEEP_AWAKE_SETTING = 'sessions.keepAwakeWhileWorking';

export function keepAwakeMode(): KeepAwake {
  try {
    const value = getConfiguration(KEEP_AWAKE_SETTING);
    return value === 'always' || value === 'never' ? value : 'whenPluggedIn';
  } catch {
    return 'whenPluggedIn';
  }
}

export type DeviceIssue = {
  id: 'notifications' | 'battery' | 'agentsOnBattery' | 'autostart' | 'phantom';
  title: string;
  detail: string;
  /** openDeviceSetting kind; absent when there is nothing to open. */
  fix?: string;
  /** A button that changes a setting instead of opening Android's. */
  action?: 'keepAwakeOnBattery';
  /** Blocking issues open the check on launch; advisory ones only list. */
  blocking: boolean;
};

type DeviceCheck = {sdk: number; manufacturer: string; notifications: boolean; batteryUnrestricted: boolean; charging?: boolean};

const XIAOMI = /xiaomi|redmi|poco/;

/** What this device still needs so terminal and Run sessions survive in the background. */
export function deviceIssues(c: DeviceCheck, keepAwake?: KeepAwake): DeviceIssue[] {
  const out: DeviceIssue[] = [];
  const xiaomi = XIAOMI.test(c.manufacturer);
  if (!c.notifications) {
    out.push({
      id: 'notifications',
      title: 'Notifications are off',
      detail: 'BRcode shows a notification while sessions run. Without it, Android can stop them in the background.',
      fix: 'notifications',
      blocking: true,
    });
  }
  if (!c.batteryUnrestricted) {
    out.push({
      id: 'battery',
      title: 'Battery restrictions are on',
      detail: `Android can pause your agents when the screen is off. ${
        xiaomi ? 'Open App info, then Battery saver, and choose No restrictions.' : 'Open App info, then Battery, and choose Unrestricted.'
      }`,
      fix: 'battery',
      blocking: true,
    });
  }
  if (keepAwake === 'whenPluggedIn' && c.charging !== true) {
    out.push({
      id: 'agentsOnBattery',
      title: 'Agents may pause on battery',
      detail: 'BRcode keeps the phone awake only while charging.',
      action: 'keepAwakeOnBattery',
      blocking: false,
    });
  }
  if (xiaomi) {
    out.push({
      id: 'autostart',
      title: 'Turn on Autostart',
      detail: 'HyperOS and MIUI can stop apps without Autostart even while a session runs.',
      fix: 'autostart',
      blocking: false,
    });
  }
  // Android 12+ limits child processes (shells, Node, Python) across all apps.
  if (c.sdk >= 31) {
    out.push({
      id: 'phantom',
      title: 'Android may stop child processes',
      detail:
        c.sdk >= 34
          ? 'If long builds or agents get killed, turn on "Disable child process restrictions" in Developer options.'
          : 'If long builds or agents get killed, keep BRcode in the foreground while they run.',
      fix: c.sdk >= 34 ? 'developer' : undefined,
      blocking: false,
    });
  }
  return out;
}

export function deviceCheck(): DeviceIssue[] {
  const app = require('../../specs/NativeBRCoreApp').default as {deviceCheck(): DeviceCheck};
  return deviceIssues(app.deviceCheck(), keepAwakeMode());
}

export async function openDeviceSetting(kind: string): Promise<void> {
  const app = require('../../specs/NativeBRCoreApp').default as {openDeviceSetting(k: string): Promise<void>};
  await app.openDeviceSetting(kind);
}

export type Capabilities = {loader: boolean; abi: string};
let caps: Capabilities | undefined;

/** Read once; a missing or failing native method means the play flavor (loader off). */
export function capabilities(): Capabilities {
  if (!caps) {
    let raw: {loader?: unknown; abi?: unknown} | undefined;
    try {
      raw = (require('../../specs/NativeBRCoreApp').default as {capabilities?: () => {loader?: unknown; abi?: unknown}}).capabilities?.();
    } catch {
      raw = undefined;
    }
    // arm64-v8a until the native side reports its ABI.
    caps = {loader: raw?.loader === true, abi: typeof raw?.abi === 'string' ? raw.abi : 'arm64-v8a'};
  }
  return caps;
}

export function resetCapabilities(): void {
  caps = undefined;
}

/** Rejects with the native code: CHECKSUM, SIGNATURE, PERMISSION, NETWORK or UNSUPPORTED. */
export async function installUpdate(url: string, sha256: string): Promise<void> {
  await (require('../../specs/NativeBRCoreApp').default as {installUpdate(u: string, h: string): Promise<void>}).installUpdate(
    url,
    sha256,
  );
}
