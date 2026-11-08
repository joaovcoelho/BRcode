/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

export const NAME_MAX = 60;
export const CHIP_NAME = 22;

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Extension name that is safe to show: no control characters, one line, at most NAME_MAX characters. */
export function safeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  return cut(name.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim(), NAME_MAX);
}

export function shortName(name: string, max = CHIP_NAME): string {
  return cut(safeName(name), max);
}
