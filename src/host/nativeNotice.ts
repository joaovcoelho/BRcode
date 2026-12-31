/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Google Play edition: what BRcode says about an extension's program that it cannot run.

import {ToastAndroid} from 'react-native';
import {openExternal} from './app';
import {ANTIGRAVITY_ID} from './extensions';
import {showMessage} from './messages';

export const NEEDS_NATIVE = 'Needs a native program, which the Google Play edition cannot run. The parts that use that program will not work.';
export const PROBABLY_NATIVE = 'Probably needs a native program, which the Google Play edition cannot run.';
export const ANTIGRAVITY_APP = "Google's Antigravity app controls an agent on your computer or in Google's cloud.";
export const GET_ANTIGRAVITY = 'Get Antigravity app';

const ANTIGRAVITY_PAGE = 'https://play.google.com/store/apps/details?id=com.google.android.apps.antigravity';

export async function getAntigravityApp(): Promise<void> {
  await openExternal(ANTIGRAVITY_PAGE).catch(() => ToastAndroid.show('Could not open Google Play.', ToastAndroid.LONG));
}

const warned = new Set<string>();

/** One warning for each extension whose program start was refused, until BRcode is closed. */
export async function nativeRefused(ext: {id: string; name: string}): Promise<void> {
  if (warned.has(ext.id)) {
    return;
  }
  warned.add(ext.id);
  const antigravity = ext.id.toLowerCase() === ANTIGRAVITY_ID;
  const choice = await showMessage({
    severity: 2,
    extensionId: ext.id,
    extensionName: ext.name,
    message: antigravity
      ? `Google Antigravity needs a program (agy) that the Google Play edition cannot run. ${ANTIGRAVITY_APP}`
      : `${ext.name} tried to start a program that the Google Play edition cannot run.`,
    items: antigravity ? [{title: GET_ANTIGRAVITY, handle: 0}] : [],
  });
  if (antigravity && choice === 0) {
    await getAntigravityApp();
  }
}
