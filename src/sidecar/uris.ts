/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadWindow (env.openExternal, env.asExternalUri) and MainThreadUrls (window.registerUriHandler).
// The outbound scheme allowlist is in the app (src/host/app.ts openExternal), the one place every
// caller passes through. Inbound brcode://<extension id>/... links come from the app (src/host/appLinks.ts).

type UriComponents = {scheme: string; authority?: string};
type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;

export const APP_SCHEME = 'brcode';
const OPEN_TIMEOUT_MS = 10_000;
// A callback an extension asked for (asExternalUri, createAppUri) arrives without a confirm prompt.
const REQUESTED_FOR_MS = 10 * 60_000;

const uriHandlers = new Map<string, {handle: number; name: string}>();
const requested = new Map<string, number>();

const remember = (uri: UriComponents) => {
  if (uri?.scheme?.toLowerCase() === APP_SCHEME && uri.authority) {
    requested.set(uri.authority.toLowerCase(), Date.now());
  }
};

// externalText: the text VS Code hands the browser for this uri (src/sidecar/main.ts).
export function windowHandlers(ask: Ask, externalText: (uri: UriComponents, uriString: string | undefined) => string, log: (text: string) => void) {
  return {
    'MainThreadWindow.$openUri': async (uri: UriComponents, uriString: string | undefined) => {
      try {
        await ask('openExternal', externalText(uri, uriString), OPEN_TIMEOUT_MS);
        return true;
      } catch (err) {
        log(`openExternal failed: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
    },
    // Resolves only: extensions pass their own callback uri (env.uriScheme) through it.
    'MainThreadWindow.$asExternalUri': async (uri: UriComponents) => {
      remember(uri);
      return uri;
    },
    'MainThreadUrls.$registerUriHandler': async (handle: number, extensionId: {value?: string} | string, name: string) => {
      const id = typeof extensionId === 'string' ? extensionId : String(extensionId?.value);
      uriHandlers.set(id.toLowerCase(), {handle, name: name || id});
    },
    'MainThreadUrls.$unregisterUriHandler': async (handle: number) => {
      for (const [id, h] of uriHandlers) {
        if (h.handle === handle) {
          uriHandlers.delete(id);
        }
      }
    },
    'MainThreadUrls.$createAppUri': async (uri: UriComponents) => {
      const appUri = {...uri, scheme: APP_SCHEME};
      remember(appUri);
      return appUri;
    },
  };
}

export type InboundResult = {status: 'none'} | {status: 'confirm'; extension: string} | {status: 'delivered'};

/**
 * An inbound brcode://<extension id>/... link. It reaches the extension's handler only when that
 * extension asked for the callback recently or the user confirmed; the app asks on 'confirm'.
 */
export async function handleInboundUri(
  uri: UriComponents,
  confirmed: boolean,
  activate: (extensionId: string) => Promise<void>,
  deliver: (handle: number) => Promise<void>,
): Promise<InboundResult> {
  const id = uri.authority?.toLowerCase();
  if (uri.scheme?.toLowerCase() !== APP_SCHEME || !id) {
    return {status: 'none'};
  }
  if (!uriHandlers.has(id)) {
    await activate(id);
  }
  const target = uriHandlers.get(id);
  if (!target) {
    return {status: 'none'};
  }
  const asked = Date.now() - (requested.get(id) ?? -Infinity) < REQUESTED_FOR_MS;
  if (!asked && !confirmed) {
    return {status: 'confirm', extension: target.name};
  }
  await deliver(target.handle);
  return {status: 'delivered'};
}
