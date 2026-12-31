/**
 * @jest-environment node
 */
const fs = require('fs');
const vm = require('vm');
const {OUT, build} = require('../build-quick-access');
const {loadEsbuild} = require('../eh-deps');

test('the app ships VS Code\'s matching code as the vendor checkout has it, and nobody edited the file', async () => {
  expect(await build()).toBe(fs.readFileSync(OUT, 'utf8'));
}, 60_000);

test('it loads in an engine like React Native, where navigator has no userAgent and process no versions', () => {
  const {code} = loadEsbuild().transformSync(fs.readFileSync(OUT, 'utf8'), {format: 'cjs'});
  const module = {exports: {}};
  vm.runInNewContext(code, {module, exports: module.exports, navigator: {product: 'ReactNative'}, process: {env: {}}, performance: {now: () => 0}, setTimeout, clearTimeout, console});
  const {prepareQuery, scoreItemFuzzy} = module.exports;
  const accessor = {getItemLabel: f => f, getItemDescription: () => undefined, getItemPath: f => f};
  expect(scoreItemFuzzy('theme.ts', prepareQuery('thm'), true, accessor, {}).score).toBeGreaterThan(0);
});
