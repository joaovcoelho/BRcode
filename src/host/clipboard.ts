/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {clipboard} from './app';

export function clipboardRead(): string {
  return clipboard();
}

export function clipboardWrite(text: unknown): void {
  if (typeof text !== 'string') {
    throw new Error('clipboard text must be a string');
  }
  clipboard(text);
}
