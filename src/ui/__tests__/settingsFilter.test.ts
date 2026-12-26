/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../host/configuration', () => ({getConfiguration: () => undefined, onConfigurationChange: () => () => undefined}));

import type {SettingDef, SettingsModel} from '../../host/settingsModel';
import {buildRows, filterSettings} from '../settings/filter';
import {invalid} from '../settings/SettingItem';

const def = (key: string, extra: Partial<SettingDef> = {}): SettingDef => ({key, title: key, type: 'string', ...extra});
const model: SettingsModel = {
  toc: [{id: 'editor', label: 'Text Editor', settings: ['editor.fontSize'], children: []}],
  settings: [def('editor.fontSize', {type: 'number', userValue: 20, default: 14}), def('telemetry.level')],
};

test('a setting no section claims is listed under Other, also by @id', () => {
  const rows = buildRows(model, '');
  expect(rows.map(r => (r.kind === 'header' ? `#${r.label}` : r.def.key))).toEqual(['#Text Editor', 'editor.fontSize', '#Other', 'telemetry.level']);
  expect(buildRows(model, '@id:telemetry.level').filter(r => r.kind === 'setting')).toHaveLength(1);
});

test('filter tokens count only at the start of a word', () => {
  expect(filterSettings(model, '@modified').map(d => d.key)).toEqual(['editor.fontSize']);
  // "x@modified" is plain text, not the filter.
  expect(filterSettings(model, 'x@modified')).toHaveLength(0);
});

test('an invalid pattern in a manifest is reported, not thrown', () => {
  expect(invalid(def('a', {pattern: '('}), 'x')).toMatch('is not valid');
  expect(invalid(def('a', {pattern: '^#[0-9a-f]{6}$', patternErrorMessage: 'Use #rrggbb'}), 'red')).toBe('Use #rrggbb');
  expect(invalid(def('a', {pattern: '^#[0-9a-f]{6}$'}), '#00ff00')).toBe('');
});
