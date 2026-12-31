/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {getConfiguration, storageGet, storageSet, updateConfiguration, type Json} from './configuration';
import {invokeMainThread} from './extHost';
import {COLOR_THEME_IDS, DEFAULT_COLOR_THEME, extensionThemeList, themeOf} from './themes';

/** One setting as the sidecar describes it (src/sidecar/settingsModel.ts): VS Code's schema subset. */
export type SettingDef = {
  key: string;
  title: string;
  type?: string | string[];
  enum?: Json[];
  enumDescriptions?: string[];
  markdownEnumDescriptions?: string[];
  enumItemLabels?: string[];
  description?: string;
  markdownDescription?: string;
  default?: Json;
  minimum?: number;
  maximum?: number;
  deprecationMessage?: string;
  markdownDeprecationMessage?: string;
  pattern?: string;
  patternErrorMessage?: string;
  scope?: number;
  order?: number;
  extensionId?: string;
  /** An extension setting's value in the extension host, which extensions can write too. */
  userValue?: Json;
};
export type TocNode = {id: string; label: string; settings: string[]; children: TocNode[]};
export type SettingsModel = {toc: TocNode[]; settings: SettingDef[]};

const CACHE_KEY = 'settings.model';

// shortcut: without the two old Visual Studio themes and high contrast, until high contrast has its outlines.
export const OFFERED_THEMES = COLOR_THEME_IDS.filter(id => !/Visual Studio|High Contrast/.test(id));

/** The ids of the Color Theme list: the built-in ones, then those of the installed extensions. */
export const offeredThemes = () => [...OFFERED_THEMES, ...extensionThemeList().map(theme => theme.id)];

function themeSetting(): Partial<SettingDef> {
  const added = extensionThemeList();
  const labels = added.length ? {enumItemLabels: [...OFFERED_THEMES.map(id => themeOf(id).label), ...added.map(theme => theme.label)]} : {};
  return {default: DEFAULT_COLOR_THEME, enum: offeredThemes(), ...labels};
}

// The ranges the app keeps (src/ui/shell/useChrome.ts) and the labels of the old page.
const APP_SCHEMA: {[key: string]: Partial<SettingDef>} = {
  'editor.fontSize': {minimum: 6, maximum: 40},
  'window.zoomLevel': {minimum: -3, maximum: 5},
  'brcode.keyboard.openOn': {title: 'Open keyboard with'},
  'brcode.keyboard.physicalKeyboard.enabled': {title: 'Keyboard › Physical Keyboard: Enabled'},
  'brcode.keyboard.physicalKeyboard.devices': {title: 'Keyboard › Physical Keyboard: Devices'},
  'brcode.extraKeys.background': {title: 'Extra keys: Background colour (#rrggbb)'},
  'brcode.extraKeys.foreground': {title: 'Extra keys: Key colour (#rrggbb)'},
  'brcode.openLinks': {title: 'BRcode: Open Links'},
};

const colour = {type: 'string', pattern: '^#[0-9a-fA-F]{6}$', patternErrorMessage: 'Use a colour as #rrggbb.'};

// Shown until the extension host has sent a model once.
const FALLBACK: Array<Omit<SettingDef, 'default'>> = [
  {key: 'editor.fontSize', title: 'Editor: Font Size', type: 'number'},
  {key: 'editor.fontFamily', title: 'Editor: Font Family', type: 'string'},
  {key: 'editor.wordWrap', title: 'Editor: Word Wrap', type: 'string', enum: ['off', 'on', 'wordWrapColumn', 'bounded']},
  {key: 'editor.tabSize', title: 'Editor: Tab Size', type: 'integer', minimum: 1},
  {key: 'editor.lineNumbers', title: 'Editor: Line Numbers', type: 'string', enum: ['on', 'off', 'relative']},
  {key: 'editor.minimap.enabled', title: 'Editor › Minimap: Enabled', type: 'boolean'},
  {key: 'workbench.colorTheme', title: 'Workbench: Color Theme', type: 'string'},
  {key: 'window.autoDetectColorScheme', title: 'Window: Auto Detect Color Scheme', type: 'boolean'},
  {key: 'window.zoomLevel', title: 'Window: Zoom Level', type: 'number'},
  {key: 'terminal.integrated.fontSize', title: 'Terminal › Integrated: Font Size', type: 'number', minimum: 6, maximum: 100},
  {key: 'files.autoSave', title: 'Files: Auto Save', type: 'string', enum: ['off', 'afterDelay', 'onFocusChange']},
  {key: 'brcode.keyboard.openOn', title: '', type: 'string', enum: ['doubleTap', 'singleTap'], enumItemLabels: ['Double tap', 'Single tap']},
  {key: 'brcode.extraKeys.background', title: '', ...colour},
  {key: 'brcode.extraKeys.foreground', title: '', ...colour},
  {key: 'brcode.openLinks', title: '', type: 'string', enum: ['inApp', 'browser']},
];

// What the app assumes when neither the user nor a default sets the key (src/ui/layout.ts WRAP_DEFAULT_ON).
const UNSET_DEFAULTS: {[key: string]: Json} = {'editor.wordWrap': 'on', 'editor.fontFamily': ''};

function fallbackModel(): SettingsModel {
  const settings = FALLBACK.map(def => ({...def, default: getConfiguration(def.key, 'default') ?? UNSET_DEFAULTS[def.key]}));
  return {toc: [{id: 'commonlyUsed', label: 'Commonly Used', settings: settings.map(def => def.key), children: []}], settings};
}

function decorate(model: SettingsModel): SettingsModel {
  return {
    toc: model.toc,
    settings: model.settings.map(def => ({
      ...def,
      title: def.title.replace(/^Brcode\b/, 'BRcode'),
      ...APP_SCHEMA[def.key],
      ...(def.key === 'workbench.colorTheme' && themeSetting()),
    })),
  };
}

function isModel(value: unknown): value is SettingsModel {
  const model = value as SettingsModel | null | undefined;
  return Array.isArray(model?.toc) && Array.isArray(model?.settings) && model.settings.length > 0;
}

function stored(): SettingsModel | undefined {
  try {
    const value: unknown = storageGet(CACHE_KEY, 'app');
    return isModel(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

// shortcut: the model (about 100 KB plus extensions) shares storage.json, which every storage read parses;
// give it its own file if reads show up in a profile.
function store(model: SettingsModel): void {
  storageSet(CACHE_KEY, model as unknown as Json, 'app').catch(() => {});
}

export function cachedSettingsModel(): SettingsModel {
  return decorate(stored() ?? fallbackModel());
}

/** undefined when the extension host does not answer: keep what cachedSettingsModel gave. */
export async function loadSettingsModel(): Promise<SettingsModel | undefined> {
  const model = await invokeMainThread('settingsModel').catch(() => undefined);
  if (!isModel(model)) {
    return undefined;
  }
  if (JSON.stringify(model) !== JSON.stringify(stored())) {
    store(model);
  }
  return decorate(model);
}

/** The value in force for the user: undefined when unset. */
export function userValueOf(def: SettingDef): Json | undefined {
  if (def.userValue !== undefined) {
    return def.userValue;
  }
  try {
    return getConfiguration(def.key, 'user') ?? undefined;
  } catch {
    return undefined;
  }
}

/** Saves to the user settings and tells the extension host; `undefined` resets. */
export async function writeSetting(def: SettingDef, value: Json | undefined): Promise<void> {
  const previous = def.userValue;
  // Set first: updateConfiguration notifies the listeners, which render this def, before it resolves.
  if (def.extensionId) {
    def.userValue = value;
  }
  try {
    await updateConfiguration(def.key, value, 'user');
  } catch (err) {
    def.userValue = previous;
    throw err;
  }
  if (def.key.startsWith('brcode.')) {
    return;
  }
  // shortcut: a write while the host is down, or a settings.json edit, does not reach extensions; resync on host start when that matters.
  invokeMainThread('updateSetting', {key: def.key, value}).catch(() => {});
  const model = def.extensionId ? stored() : undefined;
  const cached = model?.settings.find(s => s.key === def.key);
  if (cached) {
    cached.userValue = value;
    store(model!);
  }
}
