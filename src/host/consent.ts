/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// U15: offline-first network consent, one answer per online feature. Each BRcode-initiated online
// feature (marketplace search, update check, future git/network features) asks once and the answer
// is remembered under brcode.network.<feature>. Consent is read and written from the USER layer only:
// a workspace .brcode/settings.json (any repo the user opens) must never grant network access, or a
// malicious repo could pre-set a feature to allow and gain a confused-deputy network grant.

import {getConfiguration, updateConfiguration} from './configuration';

export type Consent = 'ask' | 'allow' | 'deny';

/** The settings key for a feature's consent, e.g. brcode.network.marketplace. */
export function consentKey(feature: string): string {
  return `brcode.network.${feature}`;
}

/** User-layer only: workspace/folder settings are ignored on purpose (see file header). */
export function networkConsent(feature: string): Consent {
  const v = getConfiguration(consentKey(feature), 'user');
  return v === 'allow' || v === 'deny' ? v : 'ask';
}

const listeners = new Map<string, Set<() => void>>();

export function subscribeNetworkConsent(feature: string, fn: () => void): () => void {
  const set = listeners.get(feature) ?? new Set();
  set.add(fn);
  listeners.set(feature, set);
  return () => set.delete(fn);
}

/** Writes to the user layer and notifies this feature's listeners. */
export async function setNetworkConsent(feature: string, consent: 'allow' | 'deny'): Promise<void> {
  await updateConfiguration(consentKey(feature), consent, 'user');
  listeners.get(feature)?.forEach(fn => fn());
}

/** Throws NoConsent unless the feature is allowed, and Insecure for a non-https URL. */
export function requireConsent(feature: string, url: string): void {
  if (networkConsent(feature) !== 'allow') {
    throw consentError('NoConsent', `network access for ${feature} is not allowed`);
  }
  if (!/^https:\/\//i.test(url)) {
    throw consentError('Insecure', `refusing a non-https URL: ${url}`);
  }
}

export type ConsentErrorCode = 'NoConsent' | 'Insecure';

export function consentError(code: ConsentErrorCode, message: string): Error & {code: ConsentErrorCode} {
  const err = new Error(message) as Error & {code: ConsentErrorCode};
  err.name = code;
  err.code = code;
  return err;
}
