/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadWindow: env.openExternal and env.asExternalUri. The scheme allowlist is in the app
// (src/host/app.ts openExternal), the one place every caller passes through.

type UriComponents = {scheme: string};
type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;

const OPEN_TIMEOUT_MS = 10_000;

export function windowHandlers(ask: Ask, uriText: (uri: UriComponents) => string, log: (text: string) => void) {
  return {
    'MainThreadWindow.$openUri': async (uri: UriComponents, uriString: string | undefined) => {
      try {
        await ask('openExternal', uriString ?? uriText(uri), OPEN_TIMEOUT_MS);
        return true;
      } catch (err) {
        log(`openExternal failed: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    },
    // Resolves only: extensions pass their own callback uri (env.uriScheme) through it.
    'MainThreadWindow.$asExternalUri': async (uri: UriComponents) => uri,
  };
}
