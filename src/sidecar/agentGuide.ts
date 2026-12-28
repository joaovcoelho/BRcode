/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// BRcode's guide for agents, as a skill in the home folder: the shared agents folder holds the file, the Claude
// folder links to it. A skill that the user made, edited or deleted is never written unless the user asks for it.

import {createHash} from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export const GUIDE_SKILL = 'brcode';

/** installed: as BRcode wrote it. edited: the user changed it. missing: the user deleted it. foreign: the user's own skill has the name. */
export type GuideState = 'installed' | 'edited' | 'missing' | 'foreign';
export type GuideStatus = {
  state: GuideState;
  file: string;
  /** The guide has a newer text than the one the user edited, and the user has not been told yet. */
  newer?: boolean;
};

type Record_ = {written: string; told?: string};

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const readOr = (file: string): string | undefined => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

const exists = (file: string) => fs.lstatSync(file, {throwIfNoEntry: false}) !== undefined;

function writeWhole(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const part = `${file}.part`;
  fs.writeFileSync(part, text);
  fs.renameSync(part, file);
}

export function createAgentGuide(home: string, stateFile: string) {
  const folder = path.join(home, '.agents/skills', GUIDE_SKILL);
  const file = path.join(folder, 'SKILL.md');
  const link = path.join(home, '.claude/skills', GUIDE_SKILL);

  const record = (): Record_ | undefined => {
    try {
      const saved = JSON.parse(readOr(stateFile) ?? '');
      return typeof saved?.written === 'string' ? saved : undefined;
    } catch {
      return undefined;
    }
  };
  const save = (next: Record_) => writeWhole(stateFile, JSON.stringify(next));
  const write = (text: string) => {
    writeWhole(file, text);
    if (!exists(link)) {
      fs.mkdirSync(path.dirname(link), {recursive: true});
      fs.symlinkSync(path.relative(path.dirname(link), folder), link);
    }
    save({written: sha(text)});
  };

  const status = (): GuideStatus => {
    const saved = record();
    const text = readOr(file);
    if (!saved) {
      return {state: exists(folder) || exists(link) ? 'foreign' : 'missing', file};
    }
    if (text === undefined) {
      return {state: 'missing', file};
    }
    return {state: sha(text) === saved.written ? 'installed' : 'edited', file};
  };

  return {
    status,
    /** At every start: the first install, or a newer text over an unedited guide. */
    setup(text: string): GuideStatus {
      const saved = record();
      const now = status();
      if (!saved && now.state === 'missing') {
        write(text);
        return status();
      }
      if (saved && now.state === 'installed' && saved.written !== sha(text)) {
        write(text);
      }
      if (saved && now.state === 'edited' && saved.written !== sha(text) && saved.told !== sha(text)) {
        save({...saved, told: sha(text)});
        return {...now, newer: true};
      }
      return now;
    },
    /** The user asked for it: an edited text is kept beside the new one. */
    install(text: string): GuideStatus {
      const mine = readOr(file);
      if (mine !== undefined && status().state !== 'installed') {
        let kept = path.join(folder, 'SKILL-mine.md');
        for (let n = 2; exists(kept); n++) {
          kept = path.join(folder, `SKILL-mine-${n}.md`);
        }
        fs.renameSync(file, kept);
      }
      write(text);
      return status();
    },
  };
}

export type HomeSkill = {name: string; path: string};

/** Skills in the user's home folder, once each: a linked folder is the same skill. */
export function listHomeSkills(home: string): HomeSkill[] {
  const found = new Map<string, HomeSkill>();
  for (const root of ['.agents/skills', '.claude/skills', '.copilot/skills']) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(path.join(home, root));
    } catch {
      // no such folder
    }
    for (const name of names) {
      const file = path.join(home, root, name, 'SKILL.md');
      let real: string;
      try {
        real = fs.realpathSync(file);
      } catch {
        continue;
      }
      if (!found.has(real)) {
        found.set(real, {name, path: file});
      }
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}
