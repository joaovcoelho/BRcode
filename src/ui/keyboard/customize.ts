/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {contributeCommand} from '../../core/commands';
import {getConfiguration} from '../../host/configuration';
import type {Key} from './keys';
import {DEFAULT_LAYOUT, MORE_GROUPS, PAGE_KEY_LIMIT, validateLayout, type KeyLayout} from './layout';

export const CUSTOMIZE_KEYS_COMMAND_ID = 'brcode.keyboard.customize';

export function contributeCustomizeCommand(open: () => Promise<unknown>): void {
  contributeCommand({id: CUSTOMIZE_KEYS_COMMAND_ID, title: 'Customize Extra Keys'}, async () => {
    await open();
  });
}

export function storedLayout(): ReturnType<typeof validateLayout> {
  try {
    return validateLayout(getConfiguration('brcode.extraKeys.layout'));
  } catch {
    return validateLayout(undefined); // no services yet
  }
}

export type Section = {type: 'row' | 'page' | 'group' | 'snippets'; index: number};

/** A page index one past the end is the page that the first added key creates. */
export function keysOf(layout: KeyLayout, {type, index}: Section): Key[] {
  switch (type) {
    case 'row':
      return layout.row;
    case 'page':
      return layout.pages[index] ?? [];
    case 'group':
      return layout.more[index].keys;
    case 'snippets':
      return layout.snippets;
  }
}

export const isFull = (layout: KeyLayout, section: Section): boolean =>
  section.type === 'page' && keysOf(layout, section).length >= PAGE_KEY_LIMIT;

export function canRemove(layout: KeyLayout, section: Section, key: Key): boolean {
  if (section.type === 'row') {
    return key.kind !== 'more' && key.kind !== 'keyboard';
  }
  return section.type !== 'page' || layout.pages.length > 1 || layout.pages[0].length > 1;
}

/** The page or group that a key crosses into from the edge of its own. */
function neighbour({type, index}: Section, layout: KeyLayout, step: -1 | 1): Section | undefined {
  const count = type === 'page' ? layout.pages.length : type === 'group' ? layout.more.length : 0;
  const next = index + step;
  return next >= 0 && next < count ? {type, index: next} : undefined;
}

export function canMove(layout: KeyLayout, section: Section, at: number, step: -1 | 1): boolean {
  if (keysOf(layout, section)[at + step]) {
    return true;
  }
  const to = neighbour(section, layout, step);
  return !!to && !isFull(layout, to);
}

const copy = (layout: KeyLayout): KeyLayout => JSON.parse(JSON.stringify(layout));

const dropEmptyPages = (layout: KeyLayout): KeyLayout => ({...layout, pages: layout.pages.filter(page => page.length)});

export function moveKey(layout: KeyLayout, section: Section, at: number, step: -1 | 1): KeyLayout {
  const next = copy(layout);
  const list = keysOf(next, section);
  const to = neighbour(section, next, step);
  if (list[at + step]) {
    [list[at], list[at + step]] = [list[at + step], list[at]];
  } else if (to) {
    const [key] = list.splice(at, 1);
    keysOf(next, to)[step < 0 ? 'push' : 'unshift'](key);
  }
  return dropEmptyPages(next);
}

export function removeKey(layout: KeyLayout, section: Section, at: number): KeyLayout {
  const next = copy(layout);
  keysOf(next, section).splice(at, 1);
  return dropEmptyPages(next);
}

/**
 * The bar reads a key's id aloud, so a catalog key keeps its id unless the bar (or, for a group, the More
 * menu) already has it. Anything else gets `custom-<n>`, unique in the layout.
 */
export function addKey(layout: KeyLayout, section: Section, key: Omit<Key, 'id'> & {id?: string}): KeyLayout {
  const next = copy(layout);
  if (section.type === 'page' && !next.pages[section.index]) {
    next.pages.push([]);
  }
  const bar = [...next.row, next.nav, ...next.pages.flat()];
  const menu = [...next.more.flatMap(group => group.keys), ...next.snippets];
  const taken = new Set((section.type === 'group' ? menu : bar).map(k => k.id));
  let id = key.id;
  if (!id || taken.has(id)) {
    const all = new Set([...bar, ...menu].map(k => k.id));
    let n = 1;
    while (all.has(`custom-${n}`)) {
      n++;
    }
    id = `custom-${n}`;
  }
  keysOf(next, section).push({...key, id});
  return next;
}

/** Every built-in key once, without the ones the bar must have exactly where they are. */
export const CATALOG: readonly Key[] = [
  ...DEFAULT_LAYOUT.row,
  ...DEFAULT_LAYOUT.pages.flat(),
  ...MORE_GROUPS.flatMap(group => group.keys),
].filter(
  (key, i, all) =>
    key.kind !== 'more' &&
    key.kind !== 'keyboard' &&
    all.findIndex(k => k.kind === key.kind && k.value === key.value) === i,
);

export const KEY_NAMES: readonly string[] = [
  'Escape',
  'Tab',
  'Enter',
  'Backspace',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Insert',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  ...Array.from({length: 12}, (_, i) => `F${i + 1}`),
];

export const SHORTCUT_MODIFIERS = ['Ctrl', 'Alt', 'Shift'] as const;
export type ShortcutModifier = (typeof SHORTCUT_MODIFIERS)[number];

/** `Ctrl+Shift+p`, or undefined when `name` is neither one character nor a known key name. */
export function shortcutValue(mods: readonly ShortcutModifier[], name: string): string | undefined {
  const key = name.length === 1 ? name.toLowerCase() : KEY_NAMES.find(k => k.toLowerCase() === name.toLowerCase());
  return key && [...SHORTCUT_MODIFIERS.filter(m => mods.includes(m)), key].join('+');
}

export function summary(key: Key): string {
  switch (key.kind) {
    case 'key': {
      const chord = /^((?:(?:Ctrl|Alt|Shift)\+)+)(.+)$/.exec(key.value);
      if (!chord) {
        return `Key ${key.value}`;
      }
      return `Shortcut ${chord[1]}${chord[2].length === 1 ? chord[2].toUpperCase() : chord[2]}`;
    }
    case 'text':
      return `Text ${key.value}`;
    case 'command':
      return `Command ${key.label}`;
    case 'snippet':
      return `Snippet ${key.label}`;
    case 'modifier':
      return `Modifier ${key.label}`;
    default:
      return `${key.label} button`;
  }
}
