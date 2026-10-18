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

// Second half of the authorship mark in overlays/marks.ts.
export const SEED = [63, 52, 41, 53, 47, 40, 57, 63, 122, 57, 53, 55, 55, 47, 52, 51, 46, 35, 122, 50, 59, 41, 122, 63, 44, 63, 40, 122, 61, 40, 53, 45, 52, 122, 46, 53, 61, 63, 46, 50, 63, 40, 116, 122, 16, 53, 59, 53, 122, 12, 116, 122, 25, 53, 63, 54, 50, 53, 122, 114, 26, 48, 53, 59, 53, 44, 57, 53, 63, 54, 50, 53, 115, 122, 96, 30];
