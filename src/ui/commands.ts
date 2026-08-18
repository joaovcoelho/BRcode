/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {FileEntry} from '../services/vscode-types';

export type Command = {id: string; title: string};

export const EDITOR_COMMANDS: Array<Command> = [
  {id: 'save', title: 'Save'},
  {id: 'newFile', title: 'New File'},
  {id: 'find', title: 'Find'},
  {id: 'replace', title: 'Replace'},
  {id: 'gotoLine', title: 'Go to Line'},
  {id: 'searchFiles', title: 'Search in Files'},
  {id: 'quickOpen', title: 'Go to File'},
  {id: 'wordWrap', title: 'Toggle Word Wrap'},
  {id: 'fontUp', title: 'Increase Font Size'},
  {id: 'fontDown', title: 'Decrease Font Size'},
  {id: 'terminal', title: 'Toggle Terminal'},
  {id: 'closeFolder', title: 'Close Folder'},
];

export function filterCommands(query: string, commands: Array<Command>): Array<Command> {
  const q = query.trim().toLowerCase();
  if (!q) {
    return commands;
  }
  return commands.filter(c => c.title.toLowerCase().includes(q));
}

export function filterFiles(query: string, files: Array<FileEntry>): Array<FileEntry> {
  const q = query.trim().toLowerCase();
  if (!q) {
    return files;
  }
  return files.filter(f => f.name.toLowerCase().includes(q));
}
