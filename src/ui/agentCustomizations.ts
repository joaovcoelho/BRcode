/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {homeSkills} from '../host/agentGuide';
import {list, read, type FileEntryDTO} from '../host/files';
import {getWorkspaceIdentity} from '../host/workspace';
import {explorerRootUri} from './explorer';

/** `skill`: its name, and VS Code's group for where it is: this folder, or the home folder that every project shares. */
export type CustomFile = FileEntryDTO & {label: string; skill?: {name: string; group: 'Workspace' | 'User'}};
export type Customizations = {instructions: CustomFile[]; skills: CustomFile[]; mcpFiles: CustomFile[]; mcpServers: number};

export const NO_CUSTOMIZATIONS: Customizations = {instructions: [], skills: [], mcpFiles: [], mcpServers: 0};

// Workspace locations copied from VS Code's promptFileLocations.ts (it imports services, so it cannot be imported).
const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md', '.github/copilot-instructions.md'];
const INSTRUCTION_FOLDERS: {path: string; match: (name: string) => boolean}[] = [
  {path: '.github/instructions', match: n => n.endsWith('.instructions.md')},
  {path: '.claude/rules', match: n => n.endsWith('.md')},
];
const SKILL_FOLDERS = ['.agents/skills', '.github/skills', '.claude/skills'];
const MCP_FILES = [
  {path: '.vscode/mcp.json', key: 'servers'},
  {path: '.mcp.json', key: 'mcpServers'},
];

/** Servers in an mcp.json; VS Code's is JSONC, so whole-line // comments are dropped first. */
function countServers(text: string, key: string): number {
  try {
    const servers = JSON.parse(text.replace(/^\s*\/\/.*$/gm, ''))?.[key];
    return servers && typeof servers === 'object' ? Object.keys(servers).length : 0;
  } catch {
    return 0;
  }
}

const labelled = (dir: string, entries: FileEntryDTO[]): CustomFile[] =>
  entries.map(e => ({...e, label: dir ? `${dir}/${e.name}` : e.name}));

/** The workspace's instruction files, skills and MCP servers; empty with no folder open. */
export async function readCustomizations(): Promise<Customizations> {
  const identity = getWorkspaceIdentity();
  if (!identity) {
    return NO_CUSTOMIZATIONS;
  }
  const cache = new Map<string, Promise<CustomFile[]>>();
  // Entries of one folder ('' is the root); a missing or unreadable folder is empty.
  const at = (path: string): Promise<CustomFile[]> => {
    let found = cache.get(path);
    if (!found) {
      const cut = path.lastIndexOf('/');
      found = path
        ? at(path.slice(0, Math.max(cut, 0))).then(async siblings => {
            const dir = siblings.find(e => e.name === path.slice(cut + 1) && e.type === 'directory');
            return dir ? labelled(path, await list(dir.uri).catch(() => [])) : [];
          })
        : list(explorerRootUri(identity)).then(root => labelled('', root), () => []);
      cache.set(path, found);
    }
    return found;
  };
  const fileAt = async (path: string): Promise<CustomFile[]> => {
    const cut = path.lastIndexOf('/');
    return (await at(path.slice(0, Math.max(cut, 0)))).filter(e => e.type === 'file' && e.label === path);
  };
  const flat = async (parts: Promise<CustomFile[]>[]) => (await Promise.all(parts)).flat();

  const [instructions, workspaceSkills, userSkills, mcpFiles] = await Promise.all([
    flat([
      ...INSTRUCTION_FILES.map(fileAt),
      ...INSTRUCTION_FOLDERS.map(async f => (await at(f.path)).filter(e => e.type === 'file' && f.match(e.name))),
    ]),
    flat(
      SKILL_FOLDERS.map(async folder => {
        const dirs = (await at(folder)).filter(e => e.type === 'directory');
        return flat(dirs.map(async d => (await fileAt(`${d.label}/SKILL.md`)).map((f): CustomFile => ({...f, skill: {name: d.name, group: 'Workspace'}}))));
      }),
    ),
    homeSkills().then(found =>
      found.map(({name, path}): CustomFile => ({name: 'SKILL.md', uri: `file://${path}`, type: 'file', label: path, skill: {name, group: 'User'}})),
    ),
    flat(MCP_FILES.map(f => fileAt(f.path))),
  ]);
  const counts = await Promise.all(
    mcpFiles.map(f =>
      read(f.uri).then(
        r => countServers(r.text, MCP_FILES.find(m => m.path === f.label)?.key ?? ''),
        () => 0,
      ),
    ),
  );
  return {instructions, skills: [...workspaceSkills, ...userSkills], mcpFiles, mcpServers: counts.reduce((a, b) => a + b, 0)};
}
