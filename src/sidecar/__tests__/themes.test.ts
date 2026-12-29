/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// Extension themes over the real vendor theme code. Bundled with the vendor esbuild and run in plain Node
// (see settingsModel.test.ts). Skips when the vendor build deps are absent.

import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {pathToFileURL} from 'url';

export {};

const ROOT = path.resolve(__dirname, '../../..');
const {loadEsbuild} = require('../../../scripts/eh-deps.js');
const HAVE_VENDOR = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json'));

if (!HAVE_VENDOR && process.env.BRCODE_REQUIRE_EH === '1') {
  throw new Error('BRCODE_REQUIRE_EH=1 but vendor/vscode is absent (run git submodule update --init)');
}

const FIXTURE: {[file: string]: string} = {
  'package.json': JSON.stringify({
    name: 'fixture-theme',
    publisher: 'pub',
    version: '1.0.0',
    contributes: {
      themes: [
        {id: 'fixture-night', label: '%night%', uiTheme: 'vs-dark', path: './themes/night.json'},
        {label: 'Fixture Paper', uiTheme: 'vs', path: './themes/paper.tmTheme'},
        {label: 'Broken', uiTheme: 'vs', path: './themes/missing.json'},
      ],
    },
  }),
  'package.nls.json': JSON.stringify({night: 'Fixture Night'}),
  'themes/base.json': `{
    // comments and a trailing comma are JSONC
    "colors": {"editor.background": "#101020", "sideBar.background": "#202030"},
    "tokenColors": [{"scope": "comment", "settings": {"foreground": "#607080", "fontStyle": "italic"}}],
  }`,
  'themes/night.json': `{
    "include": "./base.json",
    /* the including file wins */
    "colors": {"sideBar.background": "#303040", "focusBorder": "default"},
    "tokenColors": [
      {"settings": {"foreground": "#eeeeee"}},
      {"scope": ["keyword", "storage"], "settings": {"foreground": "#ff0000"}},
      {"scope": "keyword.control", "settings": {"foreground": "#00ff00"}},
      {"scope": "string", "settings": {"foreground": "#abc", "fontStyle": "bold underline"}},
    ],
  }`,
  'themes/paper.tmTheme': `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>settings</key><array>
  <dict><key>settings</key><dict><key>background</key><string>#fafafa</string><key>foreground</key><string>#111111</string></dict></dict>
  <dict><key>scope</key><string>constant.numeric</string><key>settings</key><dict><key>foreground</key><string>#123456</string></dict></dict>
</array></dict></plist>`,
};

(HAVE_VENDOR ? describe : describe.skip)('extension themes', () => {
  let tmp = '';
  let out: {builtIn: any[]; fixture: any[]; logs: string[]};
  const builtIn = require('../../host/generated/themes.json').themes;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brth-'));
    const extensions = path.join(tmp, 'extensions');
    for (const [file, text] of Object.entries(FIXTURE)) {
      const target = path.join(extensions, 'pub.fixture-theme-1.0.0', file);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, text);
    }
    fs.cpSync(path.join(ROOT, 'vendor/vscode/extensions/theme-defaults'), path.join(tmp, 'builtin/theme-defaults'), {recursive: true});
    const bundle = path.join(tmp, 'themes.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const at = (p: string) => JSON.stringify(path.join(ROOT, p));
    fs.writeFileSync(entry, `export {extensionThemes} from ${at('src/sidecar/themes.ts')};
export {scanExtensions} from ${at('src/sidecar/extensions.ts')};
`);
    loadEsbuild().buildSync({
      entryPoints: [entry],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      logLevel: 'error',
      tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
    });
    const code = `import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
const logs = [];
const scan = dir => V.scanExtensions({extensionsDir: dir, disabledExtensionIds: [], trusted: true}).runnable;
const themes = dir => V.extensionThemes(scan(dir), text => logs.push(text));
console.log(JSON.stringify({builtIn: await themes(${JSON.stringify(path.join(tmp, 'builtin'))}), fixture: await themes(${JSON.stringify(extensions)}), logs}));`;
    out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000, maxBuffer: 1 << 25}));
  }, 30000);

  afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

  test('a built-in theme resolved this way has exactly the colours of generated/themes.json', () => {
    expect(out.builtIn.map(theme => theme.id).sort()).toEqual(Object.keys(builtIn).sort());
    for (const {id, label, type, colors} of out.builtIn) {
      expect({id, label, type, colors}).toEqual({id, ...builtIn[id]});
    }
  });

  test('ids, translated labels, include, JSONC, defaults and .tmTheme', () => {
    const [night, paper] = out.fixture;
    expect(out.fixture.map(({id, label, type}) => [id, label, type])).toEqual([['fixture-night', 'Fixture Night', 'dark'], ['Fixture Paper', 'Fixture Paper', 'light']]);
    expect(night.colors).toMatchObject({
      'editor.background': '#101020',
      'sideBar.background': '#303040',
      // Not named by the theme: VS Code's default for a dark theme.
      'activityBar.background': '#333333',
    });
    expect(paper.colors).toMatchObject({'editor.background': '#fafafa', 'editor.foreground': '#111111'});
    expect(out.logs).toEqual([expect.stringContaining('themes/missing.json of pub.fixture-theme')]);
  });

  test('token rules take the most specific scope of the theme', () => {
    const rule = (theme: number, token: string) => out.fixture[theme].rules.find((r: any) => r.token === token);
    expect(rule(0, 'comment')).toEqual({token: 'comment', foreground: '#607080', fontStyle: 'italic'});
    expect(rule(0, 'keyword')).toEqual({token: 'keyword', foreground: '#00ff00'});
    expect(rule(0, 'string')).toEqual({token: 'string', foreground: '#aabbcc', fontStyle: 'bold underline'});
    expect(rule(0, 'number')).toBeUndefined();
    expect(rule(1, 'number')).toEqual({token: 'number', foreground: '#123456'});
  });
});
