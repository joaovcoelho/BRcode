/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {TurboModule} from 'react-native';
import {TurboModuleRegistry} from 'react-native';

export type AppDirs = {
  appRoot: string;
  tmpDir: string;
  userDataPath: string;
  extensionsPath: string;
  /** Where jniLibs executables live; LD_LIBRARY_PATH for spawned processes. */
  nativeLibDir: string;
};

export type Capabilities = {loader: boolean; abi: string};

/** What this device needs for long-running sessions (minSdk 31 to targetSdk 36). */
export type DeviceCheck = {
  sdk: number;
  manufacturer: string;
  notifications: boolean;
  batteryUnrestricted: boolean;
  /** Plugged in, the source the wake lock uses. */
  charging?: boolean;
};

/** A connected input device, as android.view.InputDevice describes it. `letters`: an alphabetic keyboard. */
export type InputKeyboard = {name: string; external: boolean; isVirtual: boolean; letters: boolean};

export interface Spec extends TurboModule {
  clipboard(text?: string): string;
  share(title: string, text: string): Promise<void>;
  /** inApp: an http(s) link opens in a Custom Tab instead of the default browser. */
  openExternal(url: string, inApp: boolean): Promise<void>;
  appDirs(): AppDirs;
  /** Flavor capabilities: loader is true only in the full flavor (BuildConfig.LOADER). */
  capabilities(): Capabilities;
  // Back with nothing left to close: background the task instead of finishing it.
  moveTaskToBack(): void;
  /** Shows the soft keyboard for the activity's focused view; does nothing without one. */
  showKeyboard(): void;
  hideKeyboard(): void;
  /** The connected input devices. The event brcodeInputDevices tells of a change. */
  inputKeyboards(): Array<InputKeyboard>;
  /** Dark navigation bar icons on a light theme; RN's StatusBar sets only the status bar. */
  setLightNavigationBar(light: boolean): void;
  /** The window's colour (#rrggbb) before React Native draws, kept for the next start. */
  setStartColor(color: string): void;
  /** kind: longPress | confirm | reject. The system haptic; follows the phone's touch feedback setting. */
  haptic(kind: string): void;
  deviceCheck(): DeviceCheck;
  /** kind: notifications | battery | autostart | developer | physicalKeyboard. All but the last fall back to the app's info screen. */
  openDeviceSetting(kind: string): Promise<void>;
  /**
   * Full flavor: downloads the APK, checks sha256 and the signing certificate, then starts the install.
   * Rejects with CHECKSUM, SIGNATURE, PERMISSION, NETWORK or UNSUPPORTED (always in the play flavor).
   */
  installUpdate(url: string, sha256: string): Promise<void>;
  /**
   * Hands a webview's HTML and its allowed local folders to the native interceptor. These four return a value only to
   * run at once: a void call waits in a queue, and the web view could ask for the page before it is there.
   */
  registerWebview(handle: string, html: string, roots: Array<string>): boolean;
  /** Drops what registerWebview stored for this handle. */
  unregisterWebview(handle: string): boolean;
  /** An HTML file of the opened folder as a page at https://<host>/<file>: `html` is its text now, `scripts` the user's yes. */
  registerPage(host: string, root: string, file: string, html: string, scripts: boolean): boolean;
  unregisterPage(host: string): boolean;
  /** Another value when a file the page uses changed. */
  pageStamp(host: string): string;
  /** Extension secrets (vscode.SecretStorage): AES-GCM under an Android Keystore key, app-private, not backed up. */
  secretGet(extensionId: string, key: string): Promise<string | null>;
  secretSet(extensionId: string, key: string, value: string): Promise<void>;
  secretDelete(extensionId: string, key: string): Promise<void>;
  secretKeys(extensionId: string): Promise<Array<string>>;
  /** The agent work to show and to stay awake for: AgentWork as JSON. Sent when it changes, and at most every 15 s while work goes on. */
  setAgentWork(work: string): boolean;
  /** What the user tapped in a notification since the last call, as JSON, else null. Read at the start, on resume and on the event. */
  takeNotificationAction(): string | null;
  /** Why Android ended the last process, as JSON {reason, at}, else null (before Android 11, or nothing recorded). */
  lastExit(): string | null;
}

export default TurboModuleRegistry.getEnforcing<Spec>('NativeBRCoreApp');
