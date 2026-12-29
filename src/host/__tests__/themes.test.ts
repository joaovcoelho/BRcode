/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import fs from 'fs';
import path from 'path';
import {
  chartColors,
  chromeTokens,
  COLOR_THEME_IDS,
  contrastRatio,
  DEFAULT_COLOR_THEME,
  editorTheme,
  flatten,
  isLightTheme,
  LIGHT_COLOR_THEME,
  resolveColorTheme,
  terminalPalette,
  themeOf,
} from '../themes';

const ROOT = path.resolve(__dirname, '../../..');
// Pairs under 4.5:1 that are VS Code's own choice in that theme (spec section 11).
const VS_CODE_BELOW: {[id: string]: string[]} = {
  'Light Modern': ['error on bg 3.4'],
  'Light+': ['fgMuted on sidebar 4.4'],
  'Visual Studio Light': ['fgMuted on sidebar 4.4'],
};
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;

test('US1-AC1: Dark 2026 is the default, with its own colours', () => {
  expect([DEFAULT_COLOR_THEME, LIGHT_COLOR_THEME]).toEqual(['Dark 2026', 'Light 2026']);
  expect(chromeTokens()).toBe(chromeTokens('Dark 2026'));
  expect(chromeTokens()).toMatchObject({sidebar: '#191a1b', activity: '#191a1b', status: '#191a1b', bg: '#121314', tabActive: '#121314'});
});

test("US1-AC4: a theme chosen under VS Code's old name stays, with that theme's real colours", () => {
  expect(['Default Dark Modern', 'Default Light Modern', 'Default Dark+', 'Default Light+'].map(id => themeOf(id).id)).toEqual(['Dark Modern', 'Light Modern', 'Dark+', 'Light+']);
  expect(chromeTokens('Default Dark Modern')).toMatchObject({sidebar: '#181818', bg: '#1f1f1f'});
});

test('US1-AC5: a theme BRcode does not have gives Dark 2026', () => {
  expect(['Dracula', '', 'constructor'].map(id => themeOf(id).id)).toEqual(Array(3).fill('Dark 2026'));
});

test('the start window has the default editor colour', () => {
  const colors = fs.readFileSync(path.join(ROOT, 'android/app/src/main/res/values/colors.xml'), 'utf8');
  expect(colors).toContain(`<color name="start">${chromeTokens().bg}</color>`);
});

describe.each(COLOR_THEME_IDS)('%s', id => {
  const t = chromeTokens(id);

  test('gives every colour the app uses', () => {
    expect(Object.entries(t).filter(([, value]) => !HEX.test(value ?? ''))).toEqual([]);
    expect([...terminalPalette(id), ...chartColors(id)].filter(c => !HEX.test(c))).toEqual([]);
    expect(terminalPalette(id)).toHaveLength(19);
    expect(terminalPalette(id).every(c => c.length === 7)).toBe(true);
    expect(editorTheme(id).base).toBe({light: 'vs', dark: 'vs-dark', hcDark: 'hc-black', hcLight: 'hc-light'}[themeOf(id).type]);
  });

  test('surfaces that cover other content are opaque', () => {
    const surfaces = ['bg', 'sidebar', 'activity', 'status', 'titleBar', 'tabBar', 'tabActive', 'tabInactive', 'menuBg', 'menuTile', 'card', 'inputBg', 'toastBg', 'buttonBg', 'badgeBg', 'hover'] as const;
    expect(surfaces.filter(name => t[name].length !== 7)).toEqual([]);
  });

  test('text reads at 4.5:1 on what is behind it', () => {
    const pairs = [
      ['fg', 'bg'], ['fg', 'sidebar'], ['fg', 'card'], ['rowUnfocusedFg', 'rowUnfocused'], ['rowFocusedFg', 'rowFocused'], ['fg', 'hover'], ['fgMuted', 'sidebar'], ['fgMuted', 'bg'],
      ['menuFg', 'menuBg'], ['tabFg', 'tabActive'], ['statusFg', 'status'], ['buttonFg', 'buttonBg'], ['badgeFg', 'badgeBg'],
      ['error', 'bg'], ['warn', 'bg'], ['added', 'bg'], ['link', 'bg'], ['placeholder', 'inputBg'],
    ] as const;
    // A see-through surface is a row of the side bar.
    const solid = (name: (typeof pairs)[number][1]) => flatten(t[name], t.sidebar);
    const low = pairs.map(([text, under]) => [`${text} on ${under}`, contrastRatio(flatten(t[text], solid(under)), solid(under))] as const).filter(([, ratio]) => ratio < 4.5);
    expect(low.map(([pair, ratio]) => `${pair} ${ratio.toFixed(1)}`)).toEqual(VS_CODE_BELOW[id] ?? []);
  });
});

// The colour table of the Settings spec (2026-12-29), with the drawn switch: [row, text or edge, behind, least].
type Name = keyof ReturnType<typeof chromeTokens>;
const TABLE: [string, Name, Name, number][] = [
  ['names and titles', 'headerFg', 'bg', 4.5],
  ['category, description, id, contents', 'fg', 'bg', 4.5],
  ['settings found', 'fgMuted', 'bg', 4.5],
  ['links', 'link', 'bg', 4.5],
  ['gear', 'icon', 'bg', 3],
  ['typed text', 'fg', 'inputBg', 4.5],
  ['hint', 'placeholder', 'inputBg', 4.5],
  ['field outline', 'fieldBorder', 'bg', 3],
  ['box value', 'dropdownFg', 'dropdownBg', 4.5],
  ['box and list outline', 'dropdownBorder', 'bg', 3],
  ['choices', 'dropdownFg', 'dropdownList', 4.5],
  ['current choice', 'optionSelectedFg', 'optionSelected', 4.5],
  ['switch outline and off thumb', 'fieldBorder', 'bg', 3],
  ['on thumb', 'switchThumbOn', 'switchOn', 3],
  ['message text', 'messageFg', 'errorBg', 4.5],
  ['bad field outline', 'error', 'bg', 3],
];

test.each(COLOR_THEME_IDS)('US1-AC3: every pair of the colour table passes in %s', id => {
  const t = chromeTokens(id);
  const rows: [string, Name, Name, number][] = themeOf(id).type.startsWith('hc') ? [...TABLE, ['current choice outline', 'optionSelectedBorder', 'dropdownList', 3]] : TABLE;
  const low = rows.flatMap(([row, top, under, least]) => {
    const behind = flatten(t[under], t.bg);
    const ratio = contrastRatio(flatten(t[top], behind), behind);
    return ratio < least ? [`${id}: ${row} (${top} on ${under}) ${ratio.toFixed(2)}`] : [];
  });
  expect(low).toEqual([]);
});

test('US1-AC4: a faint colour is replaced, a strong one stays', () => {
  expect(chromeTokens('Dark 2026')).toMatchObject({placeholder: '#8c8c8c', fieldBorder: '#8c8c8c'});
  expect(chromeTokens('Dark+').placeholder).toBe('#a6a6a6');
});

test.each(COLOR_THEME_IDS)('separators, and hints that were strong enough, keep their colour in %s', id => {
  const {colors} = themeOf(id);
  const t = chromeTokens(id);
  expect([t.separator, t.outline]).toEqual([colors['widget.border'], colors['input.border'] ?? colors['widget.border']]);
  if (id !== 'Dark 2026' && id !== 'Light 2026') {
    expect(t.placeholder).toBe(flatten(colors['input.placeholderForeground'], colors['input.background']));
  }
});

describe('resolveColorTheme', () => {
  test('auto detect follows the OS scheme and ignores the configured theme', () => {
    expect((['light', 'dark', null] as const).map(scheme => resolveColorTheme(true, scheme, 'Dark+'))).toEqual(['Light 2026', 'Dark 2026', 'Dark 2026']);
  });

  test('auto detect off applies workbench.colorTheme whatever the OS says', () => {
    expect(resolveColorTheme(false, 'light', 'Default Dark+')).toBe('Dark+');
    expect(resolveColorTheme(false, 'dark', 'Light Modern')).toBe('Light Modern');
  });
});

test('isLightTheme is true only for the light themes', () => {
  expect(COLOR_THEME_IDS.filter(isLightTheme).sort()).toEqual(['Default High Contrast Light', 'Light 2026', 'Light Modern', 'Light+', 'Visual Studio Light']);
  expect(isLightTheme()).toBe(false);
});

test('flatten draws a see-through colour over an opaque one', () => {
  expect(flatten('#ffffff80', '#000000')).toBe('#808080');
  expect(flatten('#123456', '#ffffff')).toBe('#123456');
  expect(flatten('#ffffff22', '#191a1b')).toBe('#383939');
});

// Colours that no VS Code theme has, each with its reason.
const TYPED: {[file: string]: string[]} = {
  'src/ui/keyboard/ExtraKeysBar.tsx': ['#0f1f14', '#9cf29c'], // the extra keys colours João chose; settings change them
  'src/host/configuration.ts': ['#0f1f14', '#9cf29c'], // the defaults of those settings
  'scripts/copy-monaco.js': ['#ed1'], // the id of an element
  'src/host/themes.ts': ['#00000088', '#0000001A', '#FFFFFF1F'], // scrim and press ripple: VS Code draws neither
};

test('US4-AC5: no screen has a colour typed in it', () => {
  const walk = (dir: string): string[] =>
    fs.readdirSync(path.join(ROOT, dir), {withFileTypes: true}).flatMap(e => {
      const file = `${dir}/${e.name}`;
      return e.isDirectory() ? (e.name === '__tests__' ? [] : walk(file)) : /\.tsx?$/.test(e.name) ? [file] : [];
    });
  const found = [...walk('src/ui'), ...walk('src/host'), 'App.tsx', 'scripts/copy-monaco.js'].flatMap(file => {
    const code = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
    const colors = code.match(/(?<=['"`: ,])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?=['"`; ,)])|\brgba?\(\s*\d[^)]*\)/g) ?? [];
    return colors.filter(c => !(TYPED[file] ?? []).includes(c)).map(c => `${file} ${c}`);
  });
  expect(found).toEqual([]);
});

describe('contrastRatio', () => {
  test('black on white is 21 and a colour on itself is 1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#007acc', '#007acc')).toBe(1);
  });

  test('is symmetric, accepts #rgb and #rrggbbaa and ignores the alpha', () => {
    expect(contrastRatio('#fff', '#000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#3B3B3B', '#F8F8F8')).toBeCloseTo(contrastRatio('#F8F8F8', '#3B3B3B'), 10);
    expect(contrastRatio('#00000080', '#ffffff')).toBeCloseTo(21, 5);
  });

  test('a value that is not a hex colour has no contrast', () => {
    expect(contrastRatio('red', '#ffffff')).toBe(0);
    expect(contrastRatio('rgb(0,0,0)', '#ffffff')).toBe(0);
    expect(contrastRatio('#12345', '#ffffff')).toBe(0);
  });
});
