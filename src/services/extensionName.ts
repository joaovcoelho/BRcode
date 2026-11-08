/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export const NAME_MAX = 60;
export const CHIP_NAME = 22;

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Extension text that is safe to show: one line, no control, zero-width or bidi characters, at most `max` characters. */
export function safeText(text: string, max: number): string {
  // eslint-disable-next-line no-control-regex
  return cut(text.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').trim(), max);
}

export const safeName = (name: string) => safeText(name, NAME_MAX);

export function shortName(name: string, max = CHIP_NAME): string {
  return cut(safeName(name), max);
}
