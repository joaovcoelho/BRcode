/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadUrls (window.registerUriHandler). MainThreadWindow is the vendor class; its adapters are in services.ts.
// The outbound scheme allowlist is in the app (src/host/app.ts openExternal), the one place every
// caller passes through. Inbound brcode://<extension id>/... links come from the app (src/host/appLinks.ts).

import type {MainThreadHandlers} from './protocol';
import {randomBytes} from 'crypto';

type UriComponents = {scheme: string; authority?: string; path?: string; query?: string};

export const APP_SCHEME = 'brcode';
// A callback an extension asked for (asExternalUri, createAppUri) arrives without a confirm prompt.
const REQUESTED_FOR_MS = 10 * 60_000;
const NONCE = 'brcode-nonce';

const uriHandlers = new Map<string, {handle: number; name: string}>();
// Keyed by authority + path; holds the `state` value the extension put in the link, if any.
const requested = new Map<string, {state: string | null; nonce: string; at: number}>();

const param = (query: string | undefined, name: string) => new URLSearchParams(query).get(name);
const keyOf = (uri: UriComponents) => `${uri.authority?.toLowerCase()}${uri.path ?? ''}`;

/**
 * Records a callback link an extension asked for and returns its query with a one-time nonce added
 * (VS Code desktop adds `windowId` the same way), or undefined when the link is not ours.
 */
// shortcut: the main thread does not learn which extension called, so the authority must at least
// be an extension that registered its own uri handler; upgrade when the vendor passes the caller.
export const remember = (uri: UriComponents): string | undefined => {
  if (uri?.scheme?.toLowerCase() !== APP_SCHEME || !uri.authority || !uriHandlers.has(uri.authority.toLowerCase())) {
    return undefined;
  }
  const nonce = randomBytes(16).toString('hex');
  requested.set(keyOf(uri), {state: param(uri.query, 'state'), nonce, at: Date.now()});
  return uri.query ? `${uri.query}&${NONCE}=${nonce}` : `${NONCE}=${nonce}`;
};

export function urlHandlers(): MainThreadHandlers {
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
      const query = remember(appUri);
      return query ? {...appUri, query} : appUri;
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
  isInstalled: (extensionId: string) => boolean,
  activate: (extensionId: string) => Promise<void>,
  deliver: (handle: number) => Promise<void>,
): Promise<InboundResult> {
  const id = uri.authority?.toLowerCase();
  if (uri.scheme?.toLowerCase() !== APP_SCHEME || !id || !isInstalled(id)) {
    return {status: 'none'};
  }
  if (!uriHandlers.has(id)) {
    await activate(id);
  }
  const target = uriHandlers.get(id);
  if (!target) {
    return {status: 'none'};
  }
  const want = requested.get(keyOf(uri));
  // A server that drops the nonce still matches on the extension's own state; without either, the user confirms.
  const asked =
    !!want &&
    Date.now() - want.at < REQUESTED_FOR_MS &&
    (param(uri.query, NONCE) === want.nonce || (want.state !== null && want.state === param(uri.query, 'state')));
  if (asked) {
    requested.delete(keyOf(uri));
  }
  if (!asked && !confirmed) {
    return {status: 'confirm', extension: target.name};
  }
  await deliver(target.handle);
  return {status: 'delivered'};
}
