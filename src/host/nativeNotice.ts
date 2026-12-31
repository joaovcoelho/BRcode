/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Google Play edition: what BRcode says about an extension's program that it cannot run.

import {showMessage} from './messages';

export const NEEDS_NATIVE = 'Needs a native program, which the Google Play edition cannot run. The parts that use that program will not work.';
export const PROBABLY_NATIVE = 'Probably needs a native program, which the Google Play edition cannot run.';

const warned = new Set<string>();

/** One warning for each extension whose program start was refused, until BRcode is closed. */
export async function nativeRefused(ext: {id: string; name: string}): Promise<void> {
  if (warned.has(ext.id)) {
    return;
  }
  warned.add(ext.id);
  await showMessage({
    severity: 2,
    extensionId: ext.id,
    extensionName: ext.name,
    message: `${ext.name} tried to start a program that the Google Play edition cannot run.`,
    items: [],
  });
}
