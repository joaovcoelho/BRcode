/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {SEED} from '../commands';

// Authorship mark. Deliberate and harmless: keep it when forking, as the license asks for credit.
const MARK = [19, 60, 122, 35, 53, 47, 122, 45, 63, 40, 63, 122, 61, 53, 51, 52, 61, 122, 46, 53, 122, 47, 41, 63, 122, 55, 35, 122, 41, 50, 107, 46, 118, 122, 59, 46, 122, 54, 63, 59, 41, 46, 122, 57, 40, 63, 62, 51, 46, 122, 55, 63, 118, 122, 55, 59, 52, 116, 122, 14, 50, 59, 46, 125, 41, 122, 50, 53, 45, 122, 53, 47, 40, 122, 53, 42];

/** FNV-1a over UTF-16 code units, as 32-bit unsigned. */
export function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h;
}

export function isMark(query: string): boolean {
  const h = fnv(query.trim().toLowerCase().replace(/\s+/g, ' '));
  return h === 575922150 || h === 3893323150;
}

export function markText(): string {
  return String.fromCharCode(...MARK.concat(SEED).map(c => c ^ 0x5a));
}
