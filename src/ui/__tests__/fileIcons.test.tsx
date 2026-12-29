/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import fs from 'fs';
import path from 'path';
import {fileIcon} from '../fileIcons';

const ROOT = path.resolve(__dirname, '../../..');
const seti = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor/vscode/extensions/theme-seti/icons/vs-seti-icon-theme.json'), 'utf8'));
const setiIcon = (id: string) => ({glyph: String.fromCharCode(parseInt(seti.iconDefinitions[id].fontCharacter.slice(1), 16)), color: seti.iconDefinitions[id].fontColor});

// What VS Code 1.151.1 shows for these names, João's screenshots of 12-28 among them.
test.each([
  ['main.py', '_python'],
  ['routes.json', '_json'],
  ['README.md', '_info'],
  ['Dockerfile', '_docker'],
  ['obfuscated.Dockerfile', '_docker'],
  ['.dockerignore', '_docker_1'],
  ['docker-compose.yml', '_docker_3'],
  ['.gitignore', '_git'],
  ['pyproject.toml', '_config'],
  ['.env.example', '_config'],
  ['entrypoint.sh', '_shell'],
  ['Makefile', '_makefile'],
  ['src/app/index.test.ts', '_typescript_1'],
  ['poetry.lock', '_default'],
  ['notes.xyz123', '_default'],
  ['constructor', '_default'],
])('%s has the Seti icon %s', (name, id) => {
  expect(fileIcon(name, false)).toEqual(setiIcon(id));
});

test('US5-AC3: a light theme takes the light colours', () => {
  expect(fileIcon('main.py', true)).toEqual(setiIcon('_python_light'));
});

test('US5-AC1: the licences list Seti', () => {
  expect(fs.readFileSync(path.join(ROOT, 'scripts/copy-licenses.js'), 'utf8')).toContain("'vendor/vscode/extensions/theme-seti/ThirdPartyNotices.txt'");
  expect(fs.readFileSync(path.join(ROOT, 'NOTICE.txt'), 'utf8')).toContain('Copyright (c) 2014 Jesse Weed. MIT License.');
});
