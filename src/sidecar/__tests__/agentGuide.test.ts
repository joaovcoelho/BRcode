/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

/// <reference types="node" />

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {createAgentGuide, listHomeSkills} from '../agentGuide';

let root: string;
let home: string;
const guide = () => createAgentGuide(home, path.join(root, 'guide.json'));
const agents = (file = 'SKILL.md') => path.join(home, '.agents/skills/brcode', file);
const claude = () => path.join(home, '.claude/skills/brcode/SKILL.md');
const read = (file: string) => fs.readFileSync(file, 'utf8');
const put = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  fs.writeFileSync(file, text);
};
/** Every file and link under the home folder with its content. */
const snapshot = () =>
  Object.fromEntries(
    (fs.readdirSync(home, {recursive: true}) as string[]).sort().map(name => {
      const at = path.join(home, name);
      const stat = fs.lstatSync(at);
      return [name, stat.isSymbolicLink() ? `-> ${fs.readlinkSync(at)}` : stat.isFile() ? read(at) : 'folder'];
    }),
  );

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'brguide-'));
  home = path.join(root, 'home');
  fs.mkdirSync(home);
});

test('the first start writes the skill once and links the Claude folder to it (US1-AC1)', () => {
  expect(guide().setup('v1')).toEqual({state: 'installed', file: agents()});
  expect(read(claude())).toBe('v1');
  expect(fs.lstatSync(path.dirname(claude())).isSymbolicLink()).toBe(true);
});

test("the user's own skill with this name is left alone, and nothing is linked (US1-AC3)", () => {
  put(agents(), 'my notes');
  const before = snapshot();
  expect(guide().setup('v1').state).toBe('foreign');
  expect(snapshot()).toEqual(before);
});

test("the user's own skill in the Claude folder alone also stops the install", () => {
  put(claude(), 'my notes');
  const before = snapshot();
  expect(guide().setup('v1').state).toBe('foreign');
  expect(snapshot()).toEqual(before);
});

test('a newer text replaces an unedited guide', () => {
  guide().setup('v1');
  expect(guide().setup('v2').state).toBe('installed');
  expect(read(claude())).toBe('v2');
});

test('an edited guide is unchanged by a newer one, and the user is told once for that text (US1-AC4)', () => {
  guide().setup('v1');
  put(agents(), 'v1 and my line');
  expect(guide().setup('v1')).toEqual({state: 'edited', file: agents()});
  expect(guide().setup('v2')).toMatchObject({state: 'edited', newer: true});
  expect(guide().setup('v2').newer).toBeUndefined();
  expect(guide().setup('v3').newer).toBe(true);
  expect(read(agents())).toBe('v1 and my line');
});

test('"Use new guide" keeps the edited text beside it, also the second time (US1-AC5)', () => {
  guide().setup('v1');
  put(agents(), 'mine 1');
  expect(guide().install('v2').state).toBe('installed');
  put(agents(), 'mine 2');
  guide().install('v3');
  expect([read(agents()), read(agents('SKILL-mine.md')), read(agents('SKILL-mine-2.md'))]).toEqual(['v3', 'mine 1', 'mine 2']);
});

test('a deleted guide is not created again, until the user asks (US1-AC6, US2-AC3)', () => {
  guide().setup('v1');
  fs.rmSync(path.dirname(agents()), {recursive: true});
  fs.rmSync(path.join(home, '.claude/skills/brcode'));
  expect(guide().setup('v2').state).toBe('missing');
  expect(fs.existsSync(agents())).toBe(false);
  expect(guide().install('v2').state).toBe('installed');
  expect([read(agents()), read(claude())]).toEqual(['v2', 'v2']);
});

test('home skills are listed once each, by name', () => {
  guide().setup('v1');
  put(path.join(home, '.claude/skills/audit/SKILL.md'), 'x');
  put(path.join(home, '.agents/skills/notes.txt'), 'x');
  fs.mkdirSync(path.join(home, '.agents/skills/empty'));
  expect(listHomeSkills(home)).toEqual([
    {name: 'audit', path: path.join(home, '.claude/skills/audit/SKILL.md')},
    {name: 'brcode', path: agents()},
  ]);
});
