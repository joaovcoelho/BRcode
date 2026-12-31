/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The Settings page model: every registered schema, placed in VS Code's table of contents.

import {escapeRegExpCharacters} from '../../vendor/vscode/src/vs/base/common/strings.js';
import {
  Extensions,
  OVERRIDE_PROPERTY_REGEX,
  type IConfigurationNode,
  type IConfigurationRegistry,
} from '../../vendor/vscode/src/vs/platform/configuration/common/configurationRegistry.js';
import {Registry} from '../../vendor/vscode/src/vs/platform/registry/common/platform.js';
import {getCommonlyUsedData, tocData, type ITOCEntry} from '../../vendor/vscode/src/vs/workbench/contrib/preferences/browser/settingsLayout.js';
import {wordifyKey} from '../../vendor/vscode/src/vs/workbench/contrib/preferences/common/preferences.js';
import type {SettingDef, SettingsModel, TocNode} from '../host/settingsModel';

const SCHEMA_FIELDS = [
  'type', 'enum', 'enumDescriptions', 'markdownEnumDescriptions', 'enumItemLabels', 'description', 'markdownDescription',
  'default', 'minimum', 'maximum', 'deprecationMessage', 'markdownDeprecationMessage', 'pattern', 'patternErrorMessage', 'scope', 'order',
] as const;

// shortcut: settingKeyToDisplayFormat of settingsTreeModels.ts (browser imports, does not bundle) without
// the group-prefix trim, so every row reads "Category: Title"; port the trim if a section needs short names.
function displayTitle(key: string): string {
  const dot = key.lastIndexOf('.');
  const category = dot < 0 ? '' : wordifyKey(key.slice(0, dot));
  const label = wordifyKey(key.slice(dot + 1));
  return category ? `${category}: ${label}` : label;
}

/** Sort order of the node that declares each key (vendor categories with `order` come first). */
function nodeOrders(nodes: IConfigurationNode[], inherited: number, out = new Map<string, number>()): Map<string, number> {
  for (const node of nodes) {
    const order = node.order ?? inherited;
    Object.keys(node.properties ?? {}).forEach(key => out.set(key, order));
    nodeOrders(node.allOf ?? [], order, out);
  }
  return out;
}

// shortcut: _resolveSettingsTree and getMatchingSettings of settingsTree.ts (browser module), key
// patterns only; port the tag patterns when a tocData entry needs them.
function resolveToc(entry: ITOCEntry<string>, rest: Map<string, SettingDef>): TocNode {
  const children = (entry.children ?? [])
    .filter(child => !child.hide)
    .map(child => resolveToc(child, rest))
    .filter(child => child.children.length || child.settings.length);
  const found: SettingDef[] = [];
  for (const pattern of entry.settings ?? []) {
    const regExp = new RegExp(`^${escapeRegExpCharacters(pattern).replace(/\\\*/g, '.*')}$`, 'i');
    for (const [key, def] of rest) {
      if (regExp.test(key)) {
        found.push(def);
        rest.delete(key);
      }
    }
  }
  found.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.key.localeCompare(b.key));
  return {id: entry.id, label: entry.label, settings: found.map(def => def.key), children};
}

// sessions.keepAwakeWhileWorking is an agent host setting in VS Code, outside its table of contents.
const withSessionSettings: ITOCEntry<string> = {
  ...tocData,
  children: tocData.children!.map(node => (node.id === 'chat' ? {...node, settings: [...(node.settings ?? []), 'sessions.*']} : node)),
};

export function settingsModel(userValue: (key: string) => unknown = () => undefined): SettingsModel {
  const registry = Registry.as<IConfigurationRegistry>(Extensions.Configuration);
  const orders = nodeOrders(registry.getConfigurations(), Number.MAX_SAFE_INTEGER);
  const settings: SettingDef[] = [];
  const core = new Map<string, SettingDef>();
  const brcode: string[] = [];
  const extensions = new Map<string, {label: string; keys: string[]}>();

  for (const [key, property] of Object.entries(registry.getConfigurationProperties())) {
    if (OVERRIDE_PROPERTY_REGEX.test(key)) {
      continue;
    }
    const def = {key, title: displayTitle(key)} as SettingDef & Record<string, unknown>;
    for (const field of SCHEMA_FIELDS) {
      if (property[field] !== undefined) {
        def[field] = property[field] as never;
      }
    }
    settings.push(def);
    const source = property.source;
    if (source && typeof source === 'object' && 'id' in source) {
      def.extensionId = source.id;
      def.userValue = userValue(key) as SettingDef['userValue'];
      const group = extensions.get(source.id) ?? {label: source.displayName || source.id, keys: []};
      group.keys.push(key);
      extensions.set(source.id, group);
    } else if (key.startsWith('brcode.')) {
      brcode.push(key);
    } else {
      core.set(key, def);
    }
  }

  const rank = new Map(settings.map(def => [def.key, [orders.get(def.key) ?? Number.MAX_SAFE_INTEGER, def.order ?? Number.MAX_SAFE_INTEGER]]));
  const byOrder = (a: string, b: string) => rank.get(a)![0] - rank.get(b)![0] || rank.get(a)![1] - rank.get(b)![1];
  const common = getCommonlyUsedData([{sections: [{settings: settings.map(({key}) => ({key}))}]}] as never);
  const toc: TocNode[] = [
    {id: common.id, label: common.label, settings: (common.settings ?? []).map(s => s.key), children: []},
    {id: 'brcode', label: 'BRcode', settings: brcode.sort(byOrder), children: []},
    ...resolveToc(withSessionSettings, core).children,
  ];
  if (extensions.size) {
    toc.push({
      id: 'extensions',
      label: 'Extensions',
      settings: [],
      children: [...extensions]
        .sort(([, a], [, b]) => a.label.localeCompare(b.label))
        .map(([id, group]) => ({id: `extensions/${id}`, label: group.label, settings: group.keys.sort(byOrder), children: []})),
    });
  }
  return {toc, settings};
}
