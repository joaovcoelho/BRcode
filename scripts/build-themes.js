/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Resolves VS Code's built-in themes with VS Code's own theme code and writes src/host/generated/themes.json,
// and writes the colour registry's defaults to colorDefaults.json: the sidecar resolves extension themes with them.
// usage: node scripts/build-themes.js [--check]   (--check only compares)

const fs = require('fs');
const os = require('os');
const path = require('path');
const {loadEsbuild} = require('./eh-deps');

const ROOT = path.resolve(__dirname, '..');
const VENDOR = fs.realpathSync(path.join(ROOT, 'vendor', 'vscode'));
const OUT = path.join(ROOT, 'src', 'host', 'generated', 'themes.json');
const DEFAULTS_OUT = path.join(path.dirname(OUT), 'colorDefaults.json');
const USED = path.join(ROOT, 'src', 'host', 'themeColors.json');
const DEFAULTS = 'extensions/theme-defaults';

/** Every file of the workbench that registers colours. */
function colorSources(dir = path.join(VENDOR, 'src', 'vs')) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return /^(test|sessions|electron-.*)$/.test(entry.name) ? [] : colorSources(file);
    }
    return entry.name.endsWith('.ts') && /\bregisterColor\(/.test(fs.readFileSync(file, 'utf8')) ? [file] : [];
  });
}

// Some of those files touch the DOM when they load. Nothing they build is used, so every DOM object is
// `nothing`, and so are the timers, which would keep the process alive.
const DOM = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'ResizeObserver', 'IntersectionObserver', 'customElements', 'matchMedia', 'localStorage', 'CSSStyleSheet', 'KeyboardEvent', 'MouseEvent', 'UIEvent', 'setTimeout', 'setInterval', 'setImmediate', 'MessageChannel', 'BroadcastChannel'];
const NO_BROWSER = {
  banner: {js: `(function (${DOM}) {{`},
  footer: {
    js: `}})(...new Array(${DOM.length}).fill((function () {
  const nothing = new Proxy(function () {}, {
    get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? function* () {} : key === 'then' ? undefined : key === 'length' ? 0 : nothing),
    apply: () => nothing,
    construct: () => nothing,
    has: () => true,
  });
  return nothing;
})()));`,
  },
};

const entry = () => `
${colorSources().map(file => `import ${JSON.stringify(file)};`).join('\n')}
import {registerColors} from './src/vs/workbench/contrib/terminal/common/terminalColorRegistry.ts';
import {ColorThemeData} from './src/vs/workbench/services/themes/common/colorThemeData.ts';
import {ThemeSettingDefaults, migrateThemeSettingsId} from './src/vs/workbench/services/themes/common/workbenchThemeService.ts';
import {getColorRegistry} from './src/vs/platform/theme/common/colorRegistry.ts';
import {URI} from './src/vs/base/common/uri.ts';
import {Color} from './src/vs/base/common/color.ts';
export {registerColors, ColorThemeData, ThemeSettingDefaults, migrateThemeSettingsId, getColorRegistry, URI, Color};
`;

/** VS Code's theme code as a module. \`read\` gives a vendor file's text, so a test can change one. */
async function loadThemeCode(read) {
  const esbuild = loadEsbuild();
  const {outputFiles} = await esbuild.build({
    stdin: {contents: entry(), resolveDir: VENDOR, loader: 'ts'},
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    logLevel: 'error',
    logOverride: {'empty-import-meta': 'silent'},
    packages: 'external',
    loader: {'.css': 'empty', '.svg': 'empty', '.png': 'empty'},
    ...NO_BROWSER,
    tsconfigRaw: {compilerOptions: {experimentalDecorators: true, useDefineForClassFields: false}},
    plugins: [
      {
        name: 'vendor-text',
        setup: build => build.onLoad({filter: /\.ts$/}, ({path: file}) => ({contents: read(path.relative(VENDOR, file)), loader: 'ts'})),
      },
    ],
  });
  await esbuild.stop();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brcode-themes-')), 'themes.cjs');
  fs.writeFileSync(file, outputFiles[0].text);
  try {
    return require(file);
  } finally {
    fs.rmSync(path.dirname(file), {recursive: true});
  }
}

const readVendor = file => fs.readFileSync(path.join(VENDOR, file), 'utf8');

/** Colours of VS Code's git extension: extensions declare theirs in package.json (colorExtensionPoint.ts). */
function registerExtensionColors(registry, manifest) {
  for (const {id, description, defaults} of manifest.contributes.colors) {
    const {light, dark, highContrast, highContrastLight} = defaults;
    registry.registerColor(id, {light, dark, hcDark: highContrast ?? dark, hcLight: highContrastLight ?? light}, description);
  }
}

/** The colour names BRcode uses: themeColors.json is the one place that lists them. */
function usedColors({tokens, ...lists}) {
  return [...new Set([...Object.values(tokens), ...Object.values(lists).flat(1)].flatMap(use => (use.color ? [...use.color, use.over] : use)))];
}

async function buildAll(read = readVendor) {
  const vs = await loadThemeCode(read);
  const registry = vs.getColorRegistry();
  vs.registerColors();
  registerExtensionColors(registry, JSON.parse(read('extensions/git/package.json')));
  const known = new Set(registry.getColors().map(color => color.id));
  const gone = usedColors(JSON.parse(fs.readFileSync(USED, 'utf8'))).filter(id => !known.has(id));
  if (gone.length) {
    throw new Error(`build-themes: VS Code no longer has the colours BRcode uses: ${gone.join(', ')}. Change them in src/host/themeColors.json.`);
  }
  const {contributes} = JSON.parse(read(`${DEFAULTS}/package.json`));
  const names = JSON.parse(read(`${DEFAULTS}/package.nls.json`));
  const files = {readExtensionResource: async uri => read(uri.path.slice(1))};
  const extension = {publisher: 'vscode', name: 'theme-defaults', extensionId: 'vscode.theme-defaults', extensionIsBuiltin: true};
  const themes = {};
  for (const declared of contributes.themes) {
    const label = names[declared.label.slice(1, -1)];
    const location = vs.URI.file(path.posix.join('/', DEFAULTS, declared.path));
    const theme = vs.ColorThemeData.fromExtensionTheme({...declared, label}, location, extension);
    await theme.ensureLoaded(files);
    const colors = {};
    for (const id of [...known].sort()) {
      const color = theme.getColor(id);
      if (color) {
        colors[id] = vs.Color.Format.CSS.formatHexA(color, true);
      }
    }
    themes[theme.settingsId] = {label, type: theme.type, colors};
  }
  const {COLOR_THEME_DARK: dark, COLOR_THEME_LIGHT: light} = vs.ThemeSettingDefaults;
  const service = read('src/vs/workbench/services/themes/common/workbenchThemeService.ts');
  const renamed = Object.fromEntries([...service.matchAll(/case '([^']+)':/g)].map(m => [m[1], vs.migrateThemeSettingsId(m[1])]).filter(([from, to]) => to !== from && themes[to]));
  // A Color is kept as its {r, g, b, a}; a reference or a transform is plain data already.
  const colorDefaults = Object.fromEntries(
    registry
      .getColors()
      .map(({id, defaults}) => [id, defaults])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  return {built: {defaults: {dark, light}, renamed, themes}, colorDefaults: JSON.stringify(colorDefaults, (_, value) => (value instanceof vs.Color ? value.rgba : value)) + '\n'};
}

const buildThemes = async read => (await buildAll(read)).built;

const serialize = built => `${JSON.stringify(built, null, 1)}\n`;

async function main() {
  const {built, colorDefaults} = await buildAll();
  const files = [[OUT, serialize(built)], [DEFAULTS_OUT, colorDefaults]];
  if (process.argv.includes('--check')) {
    for (const [file, text] of files) {
      if (text !== fs.readFileSync(file, 'utf8')) {
        throw new Error(`build-themes: ${path.relative(ROOT, file)} is not what VS Code gives. Run node scripts/build-themes.js.`);
      }
    }
    return;
  }
  fs.mkdirSync(path.dirname(OUT), {recursive: true});
  for (const [file, text] of files) {
    fs.writeFileSync(file, text);
    console.log(`wrote ${path.relative(ROOT, file)}`);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  }).finally(() => process.exit());
}

module.exports = {OUT, DEFAULTS_OUT, buildAll, buildThemes, readVendor, serialize, main};
