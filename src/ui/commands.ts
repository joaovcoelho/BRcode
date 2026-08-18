/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {CommandDTO} from '../host/commands';
import {listCommands} from '../host/commands';
import type {FileEntry} from '../services/vscode-types';

export type Command = CommandDTO;

/** Tiny boot set before bootHost(). After boot, palette uses listCommands(). */
export const EDITOR_COMMANDS: Array<Command> = [
  {id: 'workbench.action.files.save', title: 'Save'},
];

export function paletteCommands(): Array<Command> {
  const listed = listCommands();
  return listed.length > 0 ? listed : EDITOR_COMMANDS;
}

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
