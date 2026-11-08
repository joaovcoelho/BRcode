/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadUrls (window.registerUriHandler). MainThreadWindow is the vendor class; its adapters are in services.ts.
// The outbound scheme allowlist is in the app (src/host/app.ts openExternal), the one place every
// caller passes through. Inbound brcode://<extension id>/... links come from the app (src/host/appLinks.ts).

type UriComponents = {scheme: string; authority?: string};

export const APP_SCHEME = 'brcode';
// A callback an extension asked for (asExternalUri, createAppUri) arrives without a confirm prompt.
const REQUESTED_FOR_MS = 10 * 60_000;

const uriHandlers = new Map<string, {handle: number; name: string}>();
const requested = new Map<string, number>();

export const remember = (uri: UriComponents) => {
  if (uri?.scheme?.toLowerCase() === APP_SCHEME && uri.authority) {
    requested.set(uri.authority.toLowerCase(), Date.now());
  }
};

export function urlHandlers() {
  return {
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
