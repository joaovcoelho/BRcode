/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// docs/guide/GUIDE.md is the only source of what BRcode tells agents and people about itself. This writes
// src/host/generated/guide.json (the skill, once for each edition), or the wiki pages.
// usage: node scripts/build-guide.js [--check | --wiki <folder>]

const {createHash} = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'docs', 'guide', 'GUIDE.md');
const OUT = path.join(ROOT, 'src', 'host', 'generated', 'guide.json');

const EDITIONS = {full: 'full edition', play: 'Play Store edition'};
const DESCRIPTION =
  'Facts about the machine you are on: BRcode, a code editor app on an Android phone. Read it before you install software, start a server, use Docker, sudo, /tmp, npm, pip or apk, run long tasks, show an HTML page or a dashboard to the user, or debug an error that looks strange. Lists what does not work here and what to do instead.';

const BLOCK = /^<!-- (full|play) -->\n([\s\S]*?)^<!-- \/\1 -->\n/gm;

/** The text of one edition. The app fills in {{version}}. */
function skillText(source, edition) {
  const text = source.replace(BLOCK, (_, only, body) => (only === edition ? body : '')).replaceAll('{{edition}}', EDITIONS[edition]);
  return `---\nname: brcode\ndescription: ${JSON.stringify(DESCRIPTION)}\n---\n\n${text}`;
}

const buildGuide = source => ({full: skillText(source, 'full'), play: skillText(source, 'play')});
const serialize = built => `${JSON.stringify(built, null, 1)}\n`;

const sha = text => createHash('sha256').update(text).digest('hex').slice(0, 16);
const MARK = /\n*<!-- made from docs\/guide\/GUIDE\.md, ([0-9a-f]{16}) -->\n$/;
const NOTE = '\n\n---\nThis page is made from the guide that BRcode gives to agents. Change `docs/guide/GUIDE.md`, not this page.';

/** File name -> page: the sidebar and one page for each section. A limit of one edition says which. Home is written by hand. */
function wikiPages(source) {
  const text = source
    .replace(BLOCK, (_, only, body) => body.replace(/^- /gm, `- **${only === 'full' ? 'Full edition' : 'Play Store edition'}:** `))
    .replace(/^BRcode \{\{version\}\}, \{\{edition\}\}, on Android\. /m, '');
  const [, ...sections] = text.split(/^## /m);
  const pages = sections.map(section => {
    const title = section.slice(0, section.indexOf('\n'));
    return {file: `${title.replace(/[^A-Za-z0-9]+/g, '-')}.md`, title, body: section.slice(title.length).trim()};
  });
  const sidebar = `**[BRcode](Home)**\n\n**The guide**\n\n${pages.map(p => `- [${p.title}](${p.file.slice(0, -3)})`).join('\n')}`;
  const seal = (body, note = NOTE) => {
    const page = body + note;
    return `${page}\n\n<!-- made from docs/guide/GUIDE.md, ${sha(page)} -->\n`;
  };
  return Object.fromEntries([['_Sidebar.md', seal(sidebar, '')], ...pages.map(p => [p.file, seal(`# ${p.title}\n\n${p.body}`)])]);
}

/** Pages that someone changed by hand, or that this script did not make. */
function editedPages(folder, pages) {
  return Object.keys(pages).filter(file => {
    const at = path.join(folder, file);
    if (!fs.existsSync(at)) {
      return false;
    }
    const text = fs.readFileSync(at, 'utf8');
    const mark = MARK.exec(text);
    return !mark || sha(text.slice(0, mark.index)) !== mark[1];
  });
}

function writeWiki(folder, source) {
  const pages = wikiPages(source);
  const edited = editedPages(folder, pages);
  if (edited.length) {
    throw new Error(`edited by hand, nothing was changed: ${edited.join(', ')}`);
  }
  fs.mkdirSync(folder, {recursive: true});
  Object.entries(pages).forEach(([file, text]) => fs.writeFileSync(path.join(folder, file), text));
  return Object.keys(pages);
}

if (require.main === module) {
  const source = fs.readFileSync(SOURCE, 'utf8');
  const [mode, folder] = process.argv.slice(2);
  if (mode === '--wiki') {
    try {
      console.log(`wiki: ${writeWiki(folder, source).length} pages in ${folder}`);
    } catch (err) {
      console.error(err.message);
      process.exitCode = 1;
    }
  } else if (mode === '--check') {
    if (fs.readFileSync(OUT, 'utf8') !== serialize(buildGuide(source))) {
      console.error('src/host/generated/guide.json is out of date: run node scripts/build-guide.js');
      process.exitCode = 1;
    }
  } else {
    fs.writeFileSync(OUT, serialize(buildGuide(source)));
  }
}

module.exports = {SOURCE, OUT, buildGuide, serialize, wikiPages, writeWiki, DESCRIPTION};
