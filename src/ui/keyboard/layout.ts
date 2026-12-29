/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {KEY_KINDS, MODIFIERS, type Key, type KeyKind} from './keys';

export const PAGE_KEY_LIMIT = 5;

/** `row` and `nav` stay in place; `pages` swipe next to `nav`; `more` fills the More sheet. */
export type KeyLayout = {row: Key[]; nav: Key; pages: Key[][]; snippets: Key[]; more: KeyGroup[]};

export type KeyGroup = {title: string; keys: Key[]};

const key = (id: string, label: string, value = label): Key => ({id, label, kind: 'key', value});
const text = (id: string, char: string): Key => ({id, label: char, kind: 'text', value: char});
const command = (id: string, label: string, value: string): Key => ({
  id,
  label,
  kind: 'command',
  value,
});

export const MORE_GROUPS: readonly KeyGroup[] = [
  {
    title: 'Function keys',
    keys: Array.from({length: 12}, (_, i) => key(`f${i + 1}`, `F${i + 1}`)),
  },
  {
    title: 'Navigation',
    keys: [
      key('home', 'Home'),
      key('end', 'End'),
      key('pageUp', 'Page Up', 'PageUp'),
      key('pageDown', 'Page Down', 'PageDown'),
      key('insert', 'Insert'),
      key('delete', 'Delete'),
    ],
  },
  {
    title: 'Chords',
    keys: [...'cdzlraekuw'].map(c => key(`ctrl-${c}`, `Ctrl+${c.toUpperCase()}`, `Ctrl+${c}`)),
  },
  {
    title: 'Editor',
    keys: [
      command('save', 'Save', 'workbench.action.files.save'),
      command('find', 'Find', 'actions.find'),
      command('replace', 'Replace', 'editor.action.startFindReplaceAction'),
      command('undo', 'Undo', 'undo'),
      command('redo', 'Redo', 'redo'),
      command('palette', 'Command Palette', 'brcode.showPalette'),
      command('gotoLine', 'Go to Line', 'workbench.action.gotoLine'),
    ],
  },
];

export const DEFAULT_LAYOUT: KeyLayout = {
  row: [
    {id: 'keyboard', label: 'Keyboard', kind: 'keyboard', value: ''},
    key('escape', 'Esc', 'Escape'),
    key('tab', 'Tab'),
    {id: 'ctrl', label: 'Ctrl', kind: 'modifier', value: 'ctrl'},
    {id: 'alt', label: 'Alt', kind: 'modifier', value: 'alt'},
    {id: 'more', label: 'More', kind: 'more', value: ''},
  ],
  nav: {id: 'nav', label: 'Nav', kind: 'nav', value: ''},
  pages: [
    [
      key('left', '←', 'ArrowLeft'),
      key('down', '↓', 'ArrowDown'),
      key('up', '↑', 'ArrowUp'),
      key('right', '→', 'ArrowRight'),
      {id: 'shift', label: 'Shift', kind: 'modifier', value: 'shift'},
    ],
    [
      text('openBrace', '{'),
      text('closeBrace', '}'),
      text('openParen', '('),
      text('closeParen', ')'),
      text('semicolon', ';'),
    ],
    [
      text('openBracket', '['),
      text('closeBracket', ']'),
      text('lessThan', '<'),
      text('greaterThan', '>'),
      text('colon', ':'),
    ],
    [
      text('doubleQuote', '"'),
      text('singleQuote', "'"),
      text('equals', '='),
      text('slash', '/'),
      text('backslash', '\\'),
    ],
    [
      text('pipe', '|'),
      text('ampersand', '&'),
      text('underscore', '_'),
      text('hyphen', '-'),
      text('tilde', '~'),
    ],
  ],
  snippets: [],
  more: [...MORE_GROUPS],
};

const NO_VALUE: readonly KeyKind[] = ['nav', 'more', 'keyboard'];

function keyError(item: unknown, where: string, only?: KeyKind): string | undefined {
  if (typeof item !== 'object' || item === null) {
    return `${where} is not a key`;
  }
  const {id, label, kind, value} = item as Partial<Record<keyof Key, unknown>>;
  if (typeof id !== 'string' || !id) {
    return `${where} has no id`;
  }
  const name = `Key "${id}"`;
  if (typeof label !== 'string' || !label) {
    return `${name} has no label`;
  }
  if (!KEY_KINDS.includes(kind as KeyKind)) {
    return `${name} has an unknown kind "${String(kind)}"`;
  }
  if (only && kind !== only) {
    return `${name} must have the kind "${only}"`;
  }
  if (typeof value !== 'string' || (!value && !NO_VALUE.includes(kind as KeyKind))) {
    return `${name} has no value`;
  }
  if (kind === 'modifier' && !(MODIFIERS as readonly string[]).includes(value)) {
    return `${name} has an unknown modifier "${value}"`;
  }
  return undefined;
}

function listError(list: unknown, where: string, only?: KeyKind): string | undefined {
  if (!Array.isArray(list)) {
    return `${where} is not a list`;
  }
  // Array.from visits holes, which map and some skip.
  const error = Array.from(list, (item, i) => keyError(item, `${where}, key ${i + 1}`, only)).find(Boolean);
  if (error) {
    return error;
  }
  const ids = (list as Key[]).map(k => k.id);
  const twin = ids.find((id, i) => ids.indexOf(id) !== i);
  return twin ? `${where} has the key "${twin}" twice` : undefined;
}

function pagesError(pages: unknown): string | undefined {
  if (!Array.isArray(pages) || pages.length === 0) {
    return 'The layout has no pages';
  }
  return Array.from(pages, (page, i) => {
    const where = `Page ${i + 1}`;
    if (Array.isArray(page) && (page.length === 0 || page.length > PAGE_KEY_LIMIT)) {
      return `${where} must have 1 to ${PAGE_KEY_LIMIT} keys`;
    }
    return listError(page, where);
  }).find(Boolean);
}

function rowError(row: unknown): string | undefined {
  return (
    listError(row, 'Row 1') ??
    ((row as Key[]).filter(k => k.kind === 'more').length === 1 ? undefined : 'Row 1 needs the More key')
  );
}

function groupsError(groups: unknown): string | undefined {
  if (!Array.isArray(groups)) {
    return 'The More menu is not a list';
  }
  return Array.from(groups, (group, i) => {
    const where = `More group ${i + 1}`;
    const {title, keys} = (group ?? {}) as Partial<Record<keyof KeyGroup, unknown>>;
    if (typeof title !== 'string') {
      return `${where} has no title`;
    }
    const error = listError(keys, where);
    if (error) {
      return error;
    }
    const barOnly = (keys as Key[]).find(k => NO_VALUE.includes(k.kind));
    return barOnly ? `Key "${barOnly.id}" cannot be in the More menu` : undefined;
  }).find(Boolean);
}

/** The `brcode.extraKeys.layout` value as a usable layout. An unset value is not an error. */
export function validateLayout(value: unknown): {layout: KeyLayout; error?: string} {
  if (value === undefined || value === null) {
    return {layout: DEFAULT_LAYOUT};
  }
  if (typeof value !== 'object') {
    return {layout: DEFAULT_LAYOUT, error: 'The layout is not an object'};
  }
  const {row, nav, pages, snippets = [], more = DEFAULT_LAYOUT.more} = value as Partial<Record<keyof KeyLayout, unknown>>;
  const error =
    rowError(row) ??
    keyError(nav, 'The navigation key', 'nav') ??
    pagesError(pages) ??
    listError(snippets, 'Snippets', 'snippet') ??
    groupsError(more);
  if (error) {
    return {layout: DEFAULT_LAYOUT, error};
  }
  return {layout: {row, nav, pages, snippets, more} as KeyLayout};
}
