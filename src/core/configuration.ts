/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {defaults as themeDefaults} from '../host/generated/themes.json';
import {createDecorator, getServices, ILogService} from './instantiation';

export type ConfigScope = 'default' | 'user' | 'workspace';
export type StorageScope = 'app' | 'workspace';
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | {[key: string]: Json};

export type ConfigFs = {
  read(path: string): string | null;
  write(path: string, contents: string): void | Promise<void>;
  mkdir(path: string): void;
};

export type AsyncTextIo = {
  read(path: string): Promise<string | null>;
  /** Atomic, creating parent dirs. */
  write(path: string, text: string): Promise<void>;
};

export type ConfigurationInit = {
  fs?: ConfigFs;
  userDataPath?: string;
  posixRoot?: string;
};

export interface IConfigurationService {
  getConfiguration(section?: string, scope?: ConfigScope): Json;
  /** `undefined` removes the key. */
  updateConfiguration(key: string, value: Json | undefined, scope: ConfigScope): Promise<void>;
  storageGet(key: string, scope: StorageScope): Json | null;
  storageSet(key: string, value: Json, scope: StorageScope): Promise<void>;
}

export const IConfigurationService =
  createDecorator<IConfigurationService>('configurationService');

const DEFAULTS: {[key: string]: Json} = {
  brcode: {keyboard: {physicalKeyboard: {enabled: true, devices: {}}}, layout: {mode: 'auto'}, openLinks: 'inApp'},
  editor: {fontSize: 14, tabSize: 4, lineNumbers: 'on', minimap: {enabled: false}},
  files: {
    autoSave: 'afterDelay',
    exclude: {
      '**/.git': true,
      '**/.svn': true,
      '**/.hg': true,
      '**/.DS_Store': true,
      '**/Thumbs.db': true,
    },
  },
  search: {
    // Set, because null means no limit.
    maxResults: 20000,
    exclude: {'**/node_modules': true, '**/bower_components': true, '**/*.code-search': true},
  },
  telemetry: {telemetryLevel: 'off'},
  terminal: {integrated: {fontSize: 14}},
  window: {autoDetectColorScheme: false, zoomLevel: 0},
  workbench: {colorTheme: themeDefaults.dark, tree: {renderIndentGuides: 'onHover'}},
};

export const SETTINGS_ERRORS = 'settings.json has errors; not saved';

/** True when the text is empty or a JSON object; the same rule readObject applies. */
export function isValidSettingsText(text: string): boolean {
  if (text.trim() === '') {
    return true;
  }
  try {
    return isObj(JSON.parse(text));
  } catch {
    return false;
  }
}

export function memoryFs(files: Map<string, string> = new Map()): ConfigFs {
  return {
    read: path => files.get(path) ?? null,
    write: (path, contents) => {
      files.set(path, contents);
    },
    mkdir: () => {},
  };
}

/**
 * KTD11: real files behind the sync ConfigFs seam. `paths` are read once up front;
 * reads hit that cache, writes go to the cache and then to disk.
 */
export async function posixConfigFs(io: AsyncTextIo, paths: string[]): Promise<ConfigFs> {
  const files = new Map<string, string>();
  await Promise.all(
    paths.map(async path => {
      const text = await io.read(path).catch(() => null);
      if (text != null) {
        files.set(path, text);
      }
    }),
  );
  // ponytail: only preloaded paths read back; workspace settings follow when posixRoot is per-workspace at boot.
  return {
    read: path => files.get(path) ?? null,
    write: (path, contents) => {
      files.set(path, contents);
      return io.write(path, contents);
    },
    mkdir: () => {},
  };
}

/** posixConfigFs on NativeBRCoreFS under filesDir/user; undefined (memory) when native is absent. */
export async function nativeConfigFs(): Promise<ConfigFs | undefined> {
  try {
    const NativeBRCoreFS = require('../../specs/NativeBRCoreFS').default;
    const user = nativeUserDataPath();
    if (!user) {
      return undefined;
    }
    const posix = toPosix(nativePosixRoot());
    const paths = [join(user, 'user-settings.json'), join(user, 'storage.json')];
    if (posix) {
      paths.push(join(posix, '.brcode', 'settings.json'), join(posix, '.brcode', 'storage.json'));
    }
    return await posixConfigFs(
      {
        read: path => NativeBRCoreFS.posixReadText(path),
        write: (path, text) => NativeBRCoreFS.posixWriteTextAtomic(path, text),
      },
      paths,
    );
  } catch {
    return undefined;
  }
}

export class ConfigurationService implements IConfigurationService {
  private readonly fs: ConfigFs;
  private readonly userDataPath: string;
  private readonly posixRoot: string;
  private readonly log: ILogService;

  constructor(init: ConfigurationInit, log: ILogService) {
    this.fs = init.fs ?? memoryFs();
    this.userDataPath = init.userDataPath ?? '';
    this.posixRoot = toPosix(init.posixRoot ?? '');
    this.log = log;
  }

  getConfiguration(section?: string, scope?: ConfigScope): Json {
    const tree =
      scope === 'default'
        ? clone(DEFAULTS)
        : scope === 'user'
          ? this.readObject(this.userSettingsPath())
          : scope === 'workspace'
            ? this.readObject(this.workspaceSettingsPath())
            : merge(
                merge(clone(DEFAULTS), this.readObject(this.userSettingsPath())),
                this.readObject(this.workspaceSettingsPath()),
              );
    return getPath(tree, section);
  }

  async updateConfiguration(
    key: string,
    value: Json | undefined,
    scope: ConfigScope,
  ): Promise<void> {
    if (scope === 'default') {
      throw new Error('cannot update default scope');
    }
    const file =
      scope === 'user' ? this.userSettingsPath() : this.workspaceSettingsPath();
    if (!file) {
      this.log.warn('skip configuration write: no path for scope');
      return;
    }
    const layer = this.readObject(file, true);
    setPath(layer, key, value);
    await this.writeJson(file, layer);
  }

  storageGet(key: string, scope: StorageScope): Json | null {
    const file = this.storagePath(scope);
    if (!file) {
      return null;
    }
    const bag = this.readObject(file);
    return key in bag ? bag[key] : null;
  }

  async storageSet(key: string, value: Json, scope: StorageScope): Promise<void> {
    const file = this.storagePath(scope);
    if (!file) {
      this.log.warn('skip storage write: no path for scope');
      return;
    }
    const bag = this.readObject(file);
    bag[key] = value;
    await this.writeJson(file, bag);
  }

  userSettingsFile(): string {
    return this.userSettingsPath();
  }

  readUserSettingsText(): string {
    return this.fs.read(this.userSettingsPath()) ?? '';
  }

  /** Raw text, as the settings.json editor saves it; the fs cache takes it, so the next read sees it. */
  async writeUserSettingsText(text: string): Promise<void> {
    const file = this.userSettingsPath();
    if (!file) {
      throw new Error('no user settings file');
    }
    if (!isValidSettingsText(text)) {
      throw new Error(SETTINGS_ERRORS);
    }
    this.fs.mkdir(dirname(file));
    await this.fs.write(file, text);
  }

  private userSettingsPath(): string {
    return this.userDataPath ? join(this.userDataPath, 'user-settings.json') : '';
  }

  private workspaceSettingsPath(): string {
    return this.posixRoot ? join(this.posixRoot, '.brcode', 'settings.json') : '';
  }

  private storagePath(scope: StorageScope): string {
    if (scope === 'app') {
      return this.userDataPath ? join(this.userDataPath, 'storage.json') : '';
    }
    return this.posixRoot ? join(this.posixRoot, '.brcode', 'storage.json') : '';
  }

  /** Reads as empty when malformed; `strict` throws instead, so a write never replaces a file the user can still repair. */
  private readObject(file: string, strict = false): {[key: string]: Json} {
    if (!file) {
      return {};
    }
    const raw = this.fs.read(file);
    if (raw == null || raw.trim() === '') {
      return {};
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isObj(parsed)) {
        return parsed;
      }
    } catch {
      // handled below
    }
    this.log.warn(`malformed JSON ${file}`);
    if (strict) {
      throw new Error(SETTINGS_ERRORS);
    }
    return {};
  }

  private async writeJson(file: string, value: {[key: string]: Json}): Promise<void> {
    this.fs.mkdir(dirname(file));
    await this.fs.write(file, JSON.stringify(value, null, 2));
  }
}

export function contributeConfigurationDefaults(properties: {
  [key: string]: {default?: Json};
}): void {
  for (const [key, spec] of Object.entries(properties)) {
    if (spec && spec.default !== undefined) {
      setPath(DEFAULTS, key, spec.default);
    }
  }
}

function configurationService(): ConfigurationService | undefined {
  try {
    const service = getServices().get(IConfigurationService);
    return service instanceof ConfigurationService ? service : undefined;
  } catch {
    return undefined;
  }
}

/** Absolute path of the file updateConfiguration writes for the user scope; '' without one. */
export function userSettingsFile(): string {
  return configurationService()?.userSettingsFile() ?? '';
}

export function readUserSettingsText(): string {
  return configurationService()?.readUserSettingsText() ?? '';
}

export async function writeUserSettingsText(text: string): Promise<void> {
  const service = configurationService();
  if (!service) {
    throw new Error('no user settings file');
  }
  await service.writeUserSettingsText(text);
}

export function registerConfiguration(init?: ConfigurationInit): void {
  const locator = getServices();
  const paths = init ?? nativePaths();
  locator.register(
    IConfigurationService,
    new ConfigurationService(
      {
        fs: paths.fs ?? memoryFs(),
        userDataPath: paths.userDataPath ?? nativeUserDataPath(),
        posixRoot: paths.posixRoot ?? nativePosixRoot(),
      },
      locator.get(ILogService),
    ),
  );
}

function nativePaths(): ConfigurationInit {
  return {
    userDataPath: nativeUserDataPath(),
    posixRoot: nativePosixRoot(),
  };
}

function nativeUserDataPath(): string {
  try {
    const NativeBRCoreApp = require('../../specs/NativeBRCoreApp').default;
    const dirs = NativeBRCoreApp.appDirs();
    return typeof dirs?.userDataPath === 'string' ? dirs.userDataPath : '';
  } catch {
    return '';
  }
}

function nativePosixRoot(): string {
  try {
    const NativeBRCoreFS = require('../../specs/NativeBRCoreFS').default;
    const root = NativeBRCoreFS.posixRoot();
    return typeof root === 'string' ? root : '';
  } catch {
    return '';
  }
}

function toPosix(root: string): string {
  return root.replace(/^file:\/\//, '');
}

function join(...parts: string[]): string {
  return parts
    .filter(p => p.length > 0)
    .map((p, i) => (i === 0 ? p.replace(/\/$/, '') : p.replace(/^\//, '')))
    .join('/');
}

function dirname(file: string): string {
  const i = file.lastIndexOf('/');
  return i <= 0 ? file : file.slice(0, i);
}

function isObj(v: unknown): v is {[key: string]: Json} {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function clone(obj: {[key: string]: Json}): {[key: string]: Json} {
  return JSON.parse(JSON.stringify(obj)) as {[key: string]: Json};
}

function merge(base: {[key: string]: Json}, over: {[key: string]: Json}): {
  [key: string]: Json;
} {
  const out: {[key: string]: Json} = {...base};
  for (const key of Object.keys(over)) {
    const a = out[key];
    const b = over[key];
    out[key] = isObj(a) && isObj(b) ? merge(a, b) : b;
  }
  return out;
}

function getPath(tree: {[key: string]: Json}, section?: string): Json {
  if (!section) {
    return tree;
  }
  if (section in tree) {
    return tree[section];
  }
  let cur: Json = tree;
  for (const part of section.split('.')) {
    if (!isObj(cur) || !(part in cur)) {
      return null;
    }
    cur = cur[part];
  }
  return cur;
}

function setPath(tree: {[key: string]: Json}, key: string, value: Json | undefined): void {
  // VS Code also accepts the flat form ("editor.fontSize": 20); left in place it would win over the nested write.
  if (key.includes('.')) {
    delete tree[key];
  }
  const parts = key.split('.');
  let cur: {[key: string]: Json} = tree;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    const next = cur[part];
    if (!isObj(next)) {
      cur[part] = {};
    }
    cur = cur[part] as {[key: string]: Json};
  }
  if (value === undefined) {
    delete cur[parts[parts.length - 1]];
  } else {
    cur[parts[parts.length - 1]] = value;
  }
}
