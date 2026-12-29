/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export const KEY_KINDS = [
  'text',
  'key',
  'modifier',
  'nav',
  'command',
  'snippet',
  'more',
  'keyboard',
] as const;

export type KeyKind = (typeof KEY_KINDS)[number];

export const MODIFIERS = ['ctrl', 'alt', 'shift'] as const;

export type Modifier = (typeof MODIFIERS)[number];

export type Key = {
  id: string;
  label: string;
  kind: KeyKind;
  /**
   * text, snippet: the text to insert. key: a DOM KeyboardEvent.key name, or a chord such as
   * `Ctrl+c`. modifier: a `Modifier`. command: a command id. nav, more, keyboard: unused.
   */
  value: string;
};
