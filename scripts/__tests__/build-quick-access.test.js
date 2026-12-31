/**
 * @jest-environment node
 */
const fs = require('fs');
const {OUT, build} = require('../build-quick-access');

test('the app ships VS Code\'s matching code as the vendor checkout has it, and nobody edited the file', async () => {
  expect(await build()).toBe(fs.readFileSync(OUT, 'utf8'));
}, 60_000);
