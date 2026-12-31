/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/**
 * @jest-environment node
 */

/// <reference types="node" />

import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export {};

const ROOT = path.resolve(__dirname, '../../..');

const HAVE = fs.existsSync(path.join(ROOT, 'vendor/vscode/package.json')) && (() => {
  try {
    execFileSync('rg', ['--version']);
    return true;
  } catch {
    return false;
  }
})();
const run = HAVE ? describe : describe.skip;

type Msg = {type: string; id: number; files?: {path: string; matches: {line: number; column: number; before: string; inside: string; after: string}[]}[]; limitHit?: boolean; error?: string};

run('the Search page engine', () => {
  let built: string;
  let dir: string;
  let root: string;
  const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
    fs.writeFileSync(path.join(root, file), text);
  };

  // Bundled as build-eh bundles the sidecar (vendor patch included): Babel cannot read the vendor classes.
  beforeAll(async () => {
    const {loadEsbuild, EH_DEPS} = require('../../../scripts/eh-deps.js');
    const {vendorPatchPlugin} = require('../../../scripts/vendor-patches.js');
    built = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brsearch-build-')), 'textSearch.mjs');
    await loadEsbuild().build({
      entryPoints: [path.join(ROOT, 'src/sidecar/textSearch.ts')],
      outfile: built,
      bundle: true,
      platform: 'node',
      format: 'esm',
      logLevel: 'error',
      tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
      plugins: [vendorPatchPlugin(path.join(ROOT, 'vendor/vscode'))],
      nodePaths: [path.join(EH_DEPS, 'node_modules')],
    });
  }, 120000);
  afterAll(() => fs.rmSync(path.dirname(built), {recursive: true, force: true}));

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brsearch-'));
    root = path.join(dir, 'shop');
    write('src/App.tsx', 'import {useTheme} from "./theme";\n\n\n\n\n\n\n  const c = useTheme();\n');
    write('src/theme.ts', '\n\n\nexport function useTheme() {\n');
    write('dist/out.js', 'useTheme\n');
    write('.gitignore', 'dist\n');
  });
  afterEach(() => fs.rmSync(dir, {recursive: true, force: true}));

  function search(pattern: string, patch: object = {}, cancel = false) {
    const request = {pattern, isRegExp: false, isCaseSensitive: false, isWordMatch: false, excludes: [], includes: [], useIgnoreFiles: true, useGlobalIgnoreFiles: false, useParentIgnoreFiles: false, followSymlinks: true, dirty: [], ...patch};
    const script = `
      import {createTextSearch} from ${JSON.stringify(built)};
      const engine = createTextSearch(${JSON.stringify(root)}, ${JSON.stringify(path.join(dir, 'copies'))}, msg => console.log(JSON.stringify(msg)), () => {});
      engine.start(1, ${JSON.stringify(request)});
      ${cancel ? 'engine.cancel(1);' : ''}`;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {encoding: 'utf8'});
    const sent: Msg[] = out.split('\n').filter(Boolean).map(line => JSON.parse(line));
    const files = sent.flatMap(m => m.files ?? []);
    return {
      sent,
      files,
      end: sent.find(m => m.type === 'textSearchDone'),
      lines: files.flatMap(f => f.matches.map(m => `${f.path}:${m.line}:${m.column}`)).sort(),
    };
  }

  test('matches by line and column, .gitignore obeyed, VS Code row text', () => {
    const {lines, files, end} = search('useTheme');
    expect(lines).toEqual(['src/App.tsx:1:9', 'src/App.tsx:8:13', 'src/theme.ts:4:17']);
    expect(files.find(f => f.path === 'src/theme.ts')?.matches[0]).toMatchObject({before: 'export function ', inside: 'useTheme', after: '() {'});
    expect(files.filter(f => f.path === 'src/App.tsx').flatMap(f => f.matches).find(m => m.line === 8)).toMatchObject({before: 'const c = '});
    expect(end).toMatchObject({limitHit: false});
    expect(search('useTheme', {useIgnoreFiles: false}).lines).toContain('dist/out.js:1:1');
    expect(search('useTheme', {excludes: ['**/theme.ts']}).lines).toEqual(['src/App.tsx:1:9', 'src/App.tsx:8:13']);
  });

  test('whole word, case and regular expression', () => {
    write('words.txt', 'useTheme\nuseThemeColor\nUSETHEME\n');
    const at = (pattern: string, patch: object = {}) =>
      search(pattern, patch).files.filter(f => f.path === 'words.txt').flatMap(f => f.matches.map(m => m.line));
    expect(at('useTheme')).toEqual([1, 2, 3]);
    expect(at('useTheme', {isWordMatch: true})).toEqual([1, 3]);
    expect(at('useTheme', {isWordMatch: true, isCaseSensitive: true})).toEqual([1]);
    expect(at('use(Theme|Color)\\b', {isRegExp: true})).toEqual([1, 3]);
  });

  test('unsaved text replaces the file on disk, and the copy is removed', () => {
    const {lines} = search('useTheme', {dirty: [{path: 'src/theme.ts', text: 'const useTheme2 = 1\n'}]});
    expect(lines).toEqual(['src/App.tsx:1:9', 'src/App.tsx:8:13', 'src/theme.ts:1:7']);
    expect(fs.readdirSync(path.join(dir, 'copies'))).toEqual([]);
  });

  test('include and exclude globs, a fixed list of files, and the stamps a replace checks', () => {
    const {searchGlobs} = require('../../host/generated/vscodeSearch');
    const {textStamp} = require('../../core/searchTypes');
    const include = searchGlobs('*.ts, *.tsx');
    expect(search('useTheme', {includes: include}).lines).toEqual(['src/App.tsx:1:9', 'src/App.tsx:8:13', 'src/theme.ts:4:17']);
    expect(search('useTheme', {includes: include, excludes: searchGlobs('src/App.tsx')}).lines).toEqual(['src/theme.ts:4:17']);
    write('a[1].ts', 'useTheme\n');
    expect(search('useTheme', {only: ['a[1].ts', 'src/theme.ts']}).lines).toEqual(['a[1].ts:1:1', 'src/theme.ts:4:17']);

    const text = fs.readFileSync(path.join(root, 'src/theme.ts'), 'utf8');
    const [file] = search('useTheme', {only: ['src/theme.ts']}).files;
    expect(file).toMatchObject({stamp: textStamp(text), matches: [{context: 'export function useTheme() {', contextStart: 16, contextEnd: 24}]});
    const [unsaved] = search('useTheme', {only: ['src/theme.ts'], dirty: [{path: 'src/theme.ts', text: 'useTheme\n'}]}).files;
    expect(unsaved).toMatchObject({stamp: textStamp('useTheme\n'), disk: textStamp(text)});
  });

  test('results stop at maxResults and say so', () => {
    const {lines, end} = search('useTheme', {maxResults: 2});
    expect(lines).toHaveLength(2);
    expect(end).toMatchObject({limitHit: true});
  });

  test('a wrong pattern ends with the error, a cancelled search sends nothing', () => {
    expect(search('(', {isRegExp: true}).end?.error).toMatch(/regex/i);
    expect(search('useTheme', {}, true).sent).toEqual([]);
  });
});
