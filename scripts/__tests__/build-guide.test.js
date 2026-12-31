/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const {SOURCE, OUT, DESCRIPTION, buildGuide, serialize, wikiPages, writeWiki} = require('../build-guide');

const source = fs.readFileSync(SOURCE, 'utf8');
const built = buildGuide(source);
const headings = text => text.split('\n').filter(l => l.startsWith('## '));

test('the generated guide is up to date', () => {
  expect(fs.readFileSync(OUT, 'utf8')).toBe(serialize(built));
});

test('each edition states itself and only its own limits (US1-AC7)', () => {
  expect(built.full).toContain('{{version}}, full edition');
  expect(built.full).toContain('apk add');
  expect(built.play).toContain('{{version}}, Play Store edition');
  expect(built.play).toContain('Android does not start programs that you download in this edition');
  expect(built.play).not.toMatch(/`apk add|Linux arm64 programs run/);
  expect(headings(built.play)).toEqual(headings(built.full));
  expect(built.full + built.play).not.toMatch(/<!-- \/?(full|play)/);
});

test('the skill is short, and its description fits what every agent reads', () => {
  expect(built.full.split('\n').length).toBeLessThanOrEqual(200);
  expect(DESCRIPTION.length).toBeLessThanOrEqual(1024);
  // Quoted: a colon in a plain YAML value makes a strict reader refuse the skill.
  expect(JSON.parse(/^description: (.+)$/m.exec(built.full)[1])).toBe(DESCRIPTION);
});

test('no person, address or device is named', () => {
  expect(source).not.toMatch(/[\w.]+@[\w-]+\.\w+|\/Users\/|João|jcoelho|SM-[A-Z]\d/i);
});

describe('wiki', () => {
  const SAMPLE = `# You are running in BRcode

BRcode {{version}}, {{edition}}, on Android. It is an app.

## The opened folder

- It is a copy.

## Names

- No resolver.
<!-- full -->
- Use apk.
<!-- /full -->
<!-- play -->
- No downloads.
<!-- /play -->
`;
  let folder;
  beforeEach(() => (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'brwiki-'))));

  test('the sidebar links Home and every section, sections keep the guide text, and edition limits say which (US5-AC1)', () => {
    const pages = wikiPages(SAMPLE);
    expect(Object.keys(pages)).toEqual(['_Sidebar.md', 'The-opened-folder.md', 'Names.md']);
    expect(pages['_Sidebar.md']).toContain('[BRcode](Home)');
    expect(pages['_Sidebar.md']).toContain('- [The opened folder](The-opened-folder)\n- [Names](Names)');
    expect(pages['_Sidebar.md']).not.toContain('{{');
    expect(pages['The-opened-folder.md']).toContain('# The opened folder\n\n- It is a copy.');
    expect(pages['Names.md']).toContain('- **Full edition:** Use apk.\n- **Play Store edition:** No downloads.');
    expect(pages['The-opened-folder.md']).toContain('This page is made from the guide');
  });

  test('a folder that does not exist yet is made', () => {
    writeWiki(path.join(folder, 'phone'), SAMPLE);
    expect(fs.readdirSync(path.join(folder, 'phone'))).toContain('_Sidebar.md');
  });

  test('the wiki is written again over its own pages, never over a page edited by hand (US5-AC2)', () => {
    fs.writeFileSync(path.join(folder, 'Home.md'), 'my own words');
    writeWiki(folder, SAMPLE);
    writeWiki(folder, SAMPLE.replace('It is a copy.', 'It is a second copy.'));
    const page = path.join(folder, 'The-opened-folder.md');
    expect(fs.readFileSync(page, 'utf8')).toContain('second copy');
    expect(fs.readFileSync(path.join(folder, 'Home.md'), 'utf8')).toBe('my own words');
    fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('second', 'my'));
    const before = fs.readdirSync(folder).map(f => fs.readFileSync(path.join(folder, f), 'utf8'));
    expect(() => writeWiki(folder, SAMPLE)).toThrow('nothing was changed: The-opened-folder.md');
    expect(fs.readdirSync(folder).map(f => fs.readFileSync(path.join(folder, f), 'utf8'))).toEqual(before);
  });
});
