/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadSecretState: the values live in the app (Android Keystore); the sidecar only relays.

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
type ExtHostSecretState = {$onDidChangePassword(e: {extensionId: string; key: string}): Promise<void>};

const TIMEOUT_MS = 10_000;

export function secretHandlers(ask: Ask, ext: () => ExtHostSecretState) {
  return {
    'MainThreadSecretState.$getPassword': async (extensionId: string, key: string) =>
      (await ask('secretGet', {extensionId, key}, TIMEOUT_MS)) ?? undefined,
    'MainThreadSecretState.$setPassword': async (extensionId: string, key: string, value: string) => {
      await ask('secretSet', {extensionId, key, value}, TIMEOUT_MS);
      ext().$onDidChangePassword({extensionId, key}).catch(() => {});
    },
    'MainThreadSecretState.$deletePassword': async (extensionId: string, key: string) => {
      await ask('secretDelete', {extensionId, key}, TIMEOUT_MS);
      ext().$onDidChangePassword({extensionId, key}).catch(() => {});
    },
    'MainThreadSecretState.$getKeys': async (extensionId: string) => {
      const keys = await ask('secretKeys', {extensionId}, TIMEOUT_MS);
      return Array.isArray(keys) ? keys : [];
    },
  };
}
