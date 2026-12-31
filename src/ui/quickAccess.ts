/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// The list behind the title bar's search box: what each text in its field shows. Matching is VS Code's
// own code (generated/vscodeQuickAccess.js); the rows follow anythingQuickAccess and commandsQuickAccess.

import {create} from 'zustand';
import type {CommandDTO} from '../host/commands';
import type {Keybinding} from '../host/keybindings';
import type {WorkspaceSymbolHit} from '../host/languageFeatures';
import type {RecentFile} from '../host/quickHistory';
import {
  compareItemsByFuzzyScore,
  fuzzyContains,
  matchesBaseContiguousSubString,
  matchesWords,
  or,
  prepareQuery,
  scoreItemFuzzy,
  type FuzzyScorerCache,
  type IItemAccessor,
  type IMatch,
  type IPreparedQuery,
} from './generated/vscodeQuickAccess';

export type Action =
  | {type: 'type'; value: string; help?: false}
  | {type: 'command'; id: string}
  | {type: 'file'; file: RecentFile; recent: boolean}
  | {type: 'text'; text: string}
  | {type: 'symbol'; hit: WorkspaceSymbolHit}
  | {type: 'goto'; line: number; column: number};

export type Row = {
  key: string;
  label: string;
  description?: string;
  /** A keyboard shortcut; shown on a wide card. */
  shortcut?: string;
  /** Draws this file's picture. */
  icon?: string;
  group?: string;
  highlights?: IMatch[];
  descriptionHighlights?: IMatch[];
  /** A row without one only informs. */
  action?: Action;
};

export type Mode = 'files' | 'commands' | 'symbols' | 'line' | 'text' | 'editorSymbol' | 'help' | 'debug' | 'task';

const PREFIXES: {[prefix: string]: Mode} = {'>': 'commands', '#': 'symbols', ':': 'line', '%': 'text', '@': 'editorSymbol', '?': 'help'};

export function parseValue(value: string): {mode: Mode; filter: string} {
  const prefixed = PREFIXES[value[0]];
  if (prefixed) {
    return {mode: prefixed, filter: value.slice(1).trim()};
  }
  const word = /^(debug|task) (.*)$/i.exec(value);
  return word ? {mode: word[1].toLowerCase() as Mode, filter: word[2].trim()} : {mode: 'files', filter: value.trim()};
}

export const NO_FOLDER = 'Open a folder to see files.';
export const NO_EDITOR = 'Open a text editor first to go to a line or an offset.';
export const EMPTY_TEXT: {[mode in Mode]?: string} = {
  files: 'No matching results',
  commands: 'No matching commands',
  symbols: 'No matching workspace symbols',
};

const DEBUG: Action = {type: 'command', id: 'workbench.action.debug.start'};
const TASK: Action = {type: 'command', id: 'workbench.action.tasks.runTask'};
const EDITOR_SYMBOL: Action = {type: 'command', id: 'editor.action.quickOutline'};
const type = (value: string): Action => ({type: 'type', value});

const help = (label: string, description: string, action: Action): Row => ({key: label, label, description, action});

const GO_TO_FILE = help('Go to File', '', {type: 'type', value: '', help: false});
const COMMANDS = help('Show and Run Commands', '>', type('>'));
const TEXT = help('Search for Text', '%', type('%'));
const SYMBOL = help('Go to Symbol in Editor', '@', EDITOR_SYMBOL);
const START = help('Start Debugging', 'debug', DEBUG);
const RUN_TASK = help('Run Task', 'task', TASK);

/** The rows of the empty box, then of "?". */
export const BOX_HELP: Row[] = [GO_TO_FILE, COMMANDS, TEXT, SYMBOL, START, RUN_TASK, help('More', '?', type('?'))];
export const ALL_HELP: Row[] = [
  GO_TO_FILE,
  COMMANDS,
  TEXT,
  SYMBOL,
  help('Go to Symbol in Workspace', '#', type('#')),
  help('Go to Line', ':', type(':')),
  START,
  RUN_TASK,
  help('Help', '?', type('?')),
];

/** "debug ", "task ", "%text" and "@": the one row that does it. */
export function singleRow(mode: Mode, filter: string): Row {
  const [label, action] =
    mode === 'debug'
      ? [START.label, DEBUG]
      : mode === 'task'
        ? [RUN_TASK.label, TASK]
        : mode === 'editorSymbol'
          ? [SYMBOL.label, EDITOR_SYMBOL]
          : [filter ? `Search for '${filter}'` : TEXT.label, {type: 'text', text: filter} as Action];
  return {key: mode, label, action};
}

const chordName = (chord: string) =>
  chord
    .split('+')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('+');

const commandFilter = or(matchesBaseContiguousSubString, matchesWords);

/** VS Code's command list: the recently used first, newest first, then the rest by name. `recent` is newest first. */
export function commandRows(filter: string, commands: CommandDTO[], recent: string[], keys: Keybinding[] = []): Row[] {
  const found = commands.flatMap(command => {
    const highlights = filter ? commandFilter(filter, command.title) : [];
    return highlights || filter === command.id ? [{command, highlights: highlights ?? undefined, used: recent.indexOf(command.id)}] : [];
  });
  found.sort((a, b) =>
    a.used >= 0 && b.used >= 0 ? a.used - b.used : a.used >= 0 ? -1 : b.used >= 0 ? 1 : a.command.title.localeCompare(b.command.title),
  );
  const titles = found.map(({command}) => command.title);
  const anyUsed = found.some(row => row.used >= 0);
  return found.map(({command, highlights, used}) => {
    const chord = keys.find(row => row.command === command.id)?.key;
    return {
      key: command.id,
      label: command.title,
      description: titles.indexOf(command.title) !== titles.lastIndexOf(command.title) ? command.id : undefined,
      shortcut: chord && chordName(chord),
      group: used >= 0 ? 'recently used' : anyUsed ? 'other commands' : undefined,
      highlights,
      action: {type: 'command', id: command.id},
    };
  });
}

const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

const accessor: IItemAccessor<RecentFile> = {
  getItemLabel: file => file.name,
  getItemDescription: file => folderOf(file.path),
  getItemPath: file => file.path,
};
// VS Code scores a recent file by its name alone, unless the text has a path separator.
const nameOnly: IItemAccessor<RecentFile> = {...accessor, getItemDescription: () => undefined};

const MAX_RESULTS = 512;

function fileRow(file: RecentFile, recent: boolean, query: IPreparedQuery, scorer: IItemAccessor<RecentFile>, cache: FuzzyScorerCache): Row {
  const score = query.normalized ? scoreItemFuzzy(file, query, true, scorer, cache) : undefined;
  return {
    key: `${recent ? 'recent' : 'file'}:${file.uri}`,
    label: file.name,
    description: folderOf(file.path) || undefined,
    icon: file.name,
    group: recent ? 'recently opened' : 'file results',
    highlights: score?.labelMatch,
    descriptionHighlights: score?.descriptionMatch,
    action: {type: 'file', file, recent},
  };
}

/** "Recently opened": all of them, or the ones that match, best first. */
export function recentRows(query: IPreparedQuery, recents: RecentFile[]): Row[] {
  const cache: FuzzyScorerCache = {};
  if (!query.normalized) {
    return recents.map(file => fileRow(file, true, query, accessor, cache));
  }
  const scorer = query.containsPathSeparator ? accessor : nameOnly;
  return recents
    .filter(file => scoreItemFuzzy(file, query, true, scorer, cache).score)
    .sort((a, b) => compareItemsByFuzzyScore(a, b, query, true, scorer, cache))
    .map(file => fileRow(file, true, query, scorer, cache));
}

/**
 * "File results", a slice of the files per `step` so that typing stays quick with thousands of them.
 * As VS Code's file search does: letters in order first, on the first word, then its scorer.
 */
export function fileMatcher(query: IPreparedQuery, files: RecentFile[], taken: ReadonlySet<string>) {
  const cache: FuzzyScorerCache = {};
  const first = (query.values?.[0] ?? query).normalizedLowercase;
  const found: RecentFile[] = [];
  let at = 0;
  return {
    /** True when every file has been looked at. */
    step(count: number): boolean {
      for (const end = Math.min(files.length, at + count); at < end; at++) {
        const file = files[at];
        if (!taken.has(file.path) && (!query.normalized || (fuzzyContains(file.path, first) && scoreItemFuzzy(file, query, true, accessor, cache).score))) {
          found.push(file);
        }
      }
      return at === files.length;
    },
    rows(): Row[] {
      const best = query.normalized
        ? found.sort((a, b) => compareItemsByFuzzyScore(a, b, query, true, accessor, cache)).slice(0, MAX_RESULTS)
        : found;
      return best.map(file => fileRow(file, false, query, accessor, cache));
    },
  };
}

export const takenBy = (rows: Row[]): Set<string> =>
  new Set(rows.map(row => (row.action?.type === 'file' ? row.action.file.path : '')));

export {prepareQuery};

/** VS Code's "go to line" row (gotoLineQuickAccess.ts, without the "::offset" form). `lines`: null with no editor. */
export function lineRow(value: string, lines: string[] | null): Row {
  const info = (label: string): Row => ({key: 'line', label});
  if (!lines) {
    return info(NO_EDITOR);
  }
  const parts = value.split(/,|:|#/);
  const max = Math.max(1, lines.length);
  let line = parseInt(parts[0].trim(), 10);
  if (isNaN(line)) {
    return info(`Type a line number to go to (from 1 to ${max}).`);
  }
  line = Math.min(Math.max(1, line >= 0 ? line : max + 1 + line), max);
  const maxColumn = (lines[line - 1]?.length ?? 0) + 1;
  let column = parseInt(parts[1]?.trim(), 10);
  if (isNaN(column)) {
    const rest = parts.length < 2 ? 'or enter colon : to add a column number' : `or enter a column number (from 1 to ${maxColumn})`;
    return {key: 'line', label: `Press 'Enter' to go to line ${line} ${rest}.`, action: {type: 'goto', line, column: 1}};
  }
  column = Math.min(Math.max(1, column >= 0 ? column : maxColumn + column), maxColumn);
  return {key: 'line', label: `Press 'Enter' to go to line ${line} at column ${column}.`, action: {type: 'goto', line, column}};
}

export function symbolRows(hits: WorkspaceSymbolHit[]): Row[] {
  return hits.map(hit => {
    const file = decodeURIComponent(hit.uri.split('/').pop() ?? '');
    return {
      key: `${hit.uri}:${hit.line}:${hit.name}`,
      label: hit.name,
      description: [hit.containerName, file].filter(Boolean).join(' '),
      action: {type: 'symbol', hit},
    };
  });
}

export type Anchor = {x: number; width: number};

type State = {
  open: boolean;
  value: string;
  /** Opened from the box: an empty field lists the help rows. */
  help: boolean;
  /** The box the field grows from. */
  anchor?: Anchor;
  /** Gives the keyboard back to the editor or terminal that had it. */
  restore?: () => void;
  /** Counts openings: each one starts afresh. */
  opening: number;
};

/** The one list of the box, the command palette and Go to File. */
export const useQuickAccess = create<State>(() => ({open: false, value: '', help: false, opening: 0}));

export function showQuickAccess(value: string, from: {help?: boolean; anchor?: Anchor; restore?: () => void} = {}): void {
  useQuickAccess.setState(now => ({open: true, value, help: !!from.help, anchor: from.anchor, restore: from.restore, opening: now.opening + 1}));
}

export const closeQuickAccess = (): void => useQuickAccess.setState({open: false});
