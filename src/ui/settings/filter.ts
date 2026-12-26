/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {userValueOf, type SettingDef, type SettingsModel, type TocNode} from '../../host/settingsModel';

export type SettingsRow =
  | {kind: 'header'; id: string; label: string; depth: number}
  | {kind: 'setting'; section: string; def: SettingDef};

export function isModified(def: SettingDef): boolean {
  const user = userValueOf(def);
  return user !== undefined && JSON.stringify(user) !== JSON.stringify(def.default);
}

/** VS Code's search filters: plain text, @modified, @id:<key>, @ext:<id>. A bare setting key is an @id. */
export function filterSettings(model: SettingsModel, query: string): SettingDef[] {
  let text = query.trim();
  const ids = new Set<string>();
  const extensions = new Set<string>();
  let modifiedOnly = false;
  if (model.settings.some(def => def.key === text)) {
    ids.add(text.toLowerCase());
    text = '';
  }
  text = text
    .replace(/(^|\s)@(id|ext):(\S*)/gi, (_, lead: string, kind: string, list: string) => {
      list.split(',').filter(Boolean).forEach(item => (kind.toLowerCase() === 'id' ? ids : extensions).add(item.toLowerCase()));
      return lead;
    })
    .replace(/(^|\s)@modified\b/gi, (_, lead: string) => {
      modifiedOnly = true;
      return lead;
    })
    .trim()
    .toLowerCase();
  return model.settings.filter(
    def =>
      (!ids.size || ids.has(def.key.toLowerCase())) &&
      (!extensions.size || extensions.has(def.extensionId?.toLowerCase() ?? '')) &&
      (!modifiedOnly || isModified(def)) &&
      (!text || `${def.key}\n${def.title}\n${def.markdownDescription ?? def.description ?? ''}`.toLowerCase().includes(text)) &&
      // As in VS Code, a deprecated setting shows only while the user still sets it.
      (!(def.deprecationMessage ?? def.markdownDeprecationMessage) || userValueOf(def) !== undefined),
  );
}

/** The table of contents and its settings as one flat list; a search lists each setting once. */
export function buildRows(model: SettingsModel, query: string): SettingsRow[] {
  const shown = new Map(filterSettings(model, query).map(def => [def.key, def]));
  const searching = query.trim() !== '';
  const listed = new Set<string>();
  const walk = (node: TocNode, depth: number): SettingsRow[] => {
    if (searching && node.id === 'commonlyUsed' && model.toc.length > 1) {
      return [];
    }
    const own = node.settings.flatMap((key): SettingsRow[] => {
      const def = shown.get(key);
      if (!def || (searching && listed.has(key))) {
        return [];
      }
      listed.add(key);
      return [{kind: 'setting', section: node.id, def}];
    });
    const rows = [...own, ...node.children.flatMap(child => walk(child, depth + 1))];
    return rows.length ? [{kind: 'header', id: node.id, label: node.label, depth}, ...rows] : [];
  };
  const rows = model.toc.flatMap(node => walk(node, 0));
  // A registered setting no section claims would otherwise never show, not even by @id.
  const placed = new Set<string>();
  const place = (node: TocNode): void => {
    node.settings.forEach(key => placed.add(key));
    node.children.forEach(place);
  };
  model.toc.forEach(place);
  const other = [...shown.values()].filter(def => !placed.has(def.key));
  return other.length
    ? [...rows, {kind: 'header', id: 'other', label: 'Other', depth: 0}, ...other.map((def): SettingsRow => ({kind: 'setting', section: 'other', def}))]
    : rows;
}

/** 1-based line of `key` in settings.json, flat or nested as the app writes it; 0 when unset. */
export function settingLine(text: string, key: string): number {
  const lines = text.split('\n');
  const flat = lines.findIndex(line => line.includes(`"${key}"`));
  if (flat >= 0) {
    return flat + 1;
  }
  let at = -1;
  for (const part of key.split('.')) {
    at = lines.findIndex((line, i) => i > at && line.includes(`"${part}"`));
    if (at < 0) {
      return 0;
    }
  }
  return at + 1;
}
