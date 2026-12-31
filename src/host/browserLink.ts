/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// A terminal program (xdg-open or $BROWSER, see ExecSupport.kt) asks to open a link in the phone's
// browser. Any program output can carry that request, so the user must say yes first.

import {Alert} from 'react-native';
import {openExternal} from './app';
import {SSH_MARK, sshMark} from './ssh/link';

const WEB_URL = /^https?:\/\/[^\s\x00-\x1f\x7f]{1,2000}$/i;

let asking = false;

const askUser = (url: string) =>
  new Promise<boolean>(resolve =>
    // The query can hold an OAuth code, so the dialog never shows it.
    Alert.alert('Open in browser?', url.split(/[?#]/)[0], [
      {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
      {text: 'Open', onPress: () => resolve(true)},
    ], {cancelable: true, onDismiss: () => resolve(false)}),
  );

export async function openInBrowser(url: string, confirm = askUser): Promise<boolean> {
  if (url.startsWith(SSH_MARK)) {
    sshMark(url);
    return false;
  }
  // One dialog at a time: a program that prints the request in a loop must not stack dialogs.
  if (!WEB_URL.test(url) || asking) {
    return false;
  }
  asking = true;
  try {
    if (!(await confirm(url))) {
      return false;
    }
  } finally {
    asking = false;
  }
  await openExternal(url);
  return true;
}
