/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// Inbound brcode://<extension id>/... links (sign-in callbacks) for extension uri handlers. Other
// apps can send this scheme too, so a link the extension did not ask for needs the user's yes, and
// nothing reaches an extension in an untrusted workspace (src/sidecar/uris.ts handleInboundUri).

import {Alert, Linking} from 'react-native';
import {getPublishedIdentity} from '../core/workspace';
import {getExtHostStatus, invokeMainThread, isWorkspaceTrusted, onExtHostReady} from './extHost';

type Inbound = {status: 'none' | 'delivered'} | {status: 'confirm'; extension: string};

const askUser = (extension: string, url: string) =>
  new Promise<boolean>(resolve =>
    // The query can hold an OAuth code, so the dialog never shows it.
    Alert.alert('Open link in extension?', `${extension} will receive:\n${url.split(/[?#]/)[0]}`, [
      {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
      {text: 'Open', onPress: () => resolve(true)},
    ], {cancelable: true, onDismiss: () => resolve(false)}),
  );

export async function openAppLink(url: string, confirm = askUser): Promise<boolean> {
  const posixRoot = getPublishedIdentity()?.posixRoot;
  if (!/^brcode:\/\//i.test(url) || !posixRoot || !isWorkspaceTrusted(posixRoot)) {
    return false;
  }
  const first = (await invokeMainThread('handleExternalUri', {uri: url})) as Inbound;
  if (first?.status !== 'confirm') {
    return first?.status === 'delivered';
  }
  if (!(await confirm(first.extension, url))) {
    return false;
  }
  const second = (await invokeMainThread('handleExternalUri', {uri: url, confirmed: true})) as Inbound;
  return second?.status === 'delivered';
}

/** Links that arrive before the extension host is ready wait here; onExtHostReady delivers them. */
export function wireAppLinks(): void {
  const queued: string[] = [];
  const flush = () => {
    if (getExtHostStatus().state === 'ready') {
      queued.splice(0).forEach(url => openAppLink(url).catch(() => false));
    }
  };
  const open = (url?: string | null) => {
    if (url) {
      queued.push(url);
      flush();
    }
  };
  onExtHostReady(flush);
  Linking.getInitialURL().then(open, () => {});
  Linking.addEventListener('url', event => open(event.url));
}
