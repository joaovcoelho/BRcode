/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

// The Settings page model over the real vendor registry. Bundled with the vendor esbuild and run in
// plain Node (see state.test.ts). Skips when the vendor build deps are absent.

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

(HAVE_VENDOR ? describe : describe.skip)('settings model', () => {
  let tmp = '';
  let model: any;
  const setting = (key: string) => model.settings.find((s: any) => s.key === key);
  const section = (id: string, nodes: any[] = model.toc): any =>
    nodes.reduce((found, node) => found ?? (node.id === id ? node : section(id, node.children)), undefined);
  const allKeys = (nodes: any[]): string[] => nodes.flatMap(node => [...node.settings, ...allKeys(node.children)]);

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'brsm-'));
    const bundle = path.join(tmp, 'model.mjs');
    const entry = path.join(tmp, 'entry.ts');
    const at = (p: string) => JSON.stringify(path.join(ROOT, p));
    fs.writeFileSync(entry, `export {updateExtensionSettings} from ${at('src/sidecar/configuration.ts')};
export {settingsModel} from ${at('src/sidecar/settingsModel.ts')};
`);
    loadEsbuild().buildSync({
      entryPoints: [entry],
      outfile: bundle,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      logLevel: 'warning',
      tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
    });
    const code = `import * as V from ${JSON.stringify(pathToFileURL(bundle).href)};
V.updateExtensionSettings({remove: [], add: [{identifier: {value: 'pub.ext'}, displayName: 'My Ext', contributes: {configuration: {properties: {
  'myExt.enabled': {type: 'boolean', default: true, description: 'Turns My Ext on.'},
}}}}]});
console.log(JSON.stringify(V.settingsModel(key => key === 'myExt.enabled' ? false : undefined)));`;
    model = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', timeout: 20000, maxBuffer: 1 << 25}));
  }, 30000);

  afterAll(() => fs.rmSync(tmp, {recursive: true, force: true}));

  test('US4-AC5: the two physical keyboard settings are in the BRcode section', () => {
    expect(section('brcode').settings).toEqual(expect.arrayContaining(['brcode.keyboard.physicalKeyboard.enabled', 'brcode.keyboard.physicalKeyboard.devices']));
    expect(setting('brcode.keyboard.physicalKeyboard.enabled').default).toBe(true);
  });

  test("editor settings carry VS Code's titles and descriptions", () => {
    expect(setting('editor.fontSize')).toMatchObject({title: 'Editor: Font Size', description: 'Controls the font size in pixels.', default: 14});
    expect(section('editor/font').settings).toContain('editor.fontSize');
    expect(section('commonlyUsed').settings).toContain('editor.fontSize');
  });

  test("BRcode's editor defaults override VS Code's", () => {
    expect(setting('editor.wordWrap').default).toBe('on');
    expect(setting('editor.minimap.enabled').default).toBe(false);
  });

  test("an extension's settings are under Extensions > its name, with its user value", () => {
    expect(section('extensions/pub.ext')).toMatchObject({label: 'My Ext', settings: ['myExt.enabled']});
    expect(setting('myExt.enabled')).toMatchObject({description: 'Turns My Ext on.', extensionId: 'pub.ext', userValue: false});
  });

  test('every setting of the old page is registered and placed in the table of contents', () => {
    const old = [
      'editor.fontSize', 'editor.fontFamily', 'editor.wordWrap', 'editor.tabSize', 'editor.lineNumbers', 'editor.minimap.enabled',
      'workbench.colorTheme', 'window.autoDetectColorScheme', 'window.zoomLevel', 'terminal.integrated.fontSize', 'files.autoSave',
      'brcode.keyboard.openOn', 'brcode.extraKeys.background', 'brcode.extraKeys.foreground', 'brcode.openLinks',
    ];
    expect(allKeys(model.toc)).toEqual(expect.arrayContaining(old));
    expect(section('brcode').settings).toContain('brcode.keyboard.openOn');
    expect(model.settings.map((s: any) => s.key).filter((key: string) => !allKeys(model.toc).includes(key))).toEqual([]);
  });
});
