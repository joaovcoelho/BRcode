/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const fs = require('fs');
const {OUT, buildThemes, readVendor, serialize} = require('../build-themes');

const DARK_2026 = 'extensions/theme-defaults/themes/2026-dark.json';
const LIST_COLORS = 'src/vs/platform/theme/common/colors/listColors.ts';

jest.setTimeout(60_000);

/** VS Code's files with one text changed in one of them. */
const changed = (file, from, to) => name => {
  const text = readVendor(name);
  if (name !== file) {
    return text;
  }
  expect(text).toContain(from);
  return text.replace(from, to);
};

test('US4-AC1: the app ships the ten themes as VS Code resolves them, and nobody edited the file', async () => {
  const built = await buildThemes();
  expect(serialize(built)).toBe(fs.readFileSync(OUT, 'utf8'));
  expect(Object.keys(built.themes)).toHaveLength(10);
  expect(built.themes['Dark 2026'].colors).toMatchObject({
    'sideBar.background': '#191a1b',
    'editor.background': '#121314',
    'tree.indentGuidesStroke': '#585858',
  });
});

test('US4-AC2: a colour changed in the theme file arrives without a change in BRcode', async () => {
  const {themes} = await buildThemes(changed(DARK_2026, '"sideBar.background": "#191A1B"', '"sideBar.background": "#101010"'));
  expect(themes['Dark 2026'].colors['sideBar.background']).toBe('#101010');
});

test('US4-AC3: the build fails and names a colour BRcode uses that VS Code no longer has', async () => {
  const read = changed(LIST_COLORS, "registerColor('tree.indentGuidesStroke'", "registerColor('tree.renamedStroke'");
  await expect(buildThemes(read)).rejects.toThrow('tree.indentGuidesStroke');
});
