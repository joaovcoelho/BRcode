/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Sign-in prompts for extension authentication (src/sidecar/auth.ts asks through hostRequest).

import {Alert, type AlertButton} from 'react-native';
import {clipboard, openExternal} from './app';
import {panelShown, whenScreenFree, whenUserAsks, type ExtensionRequest} from '../services/panels';
import {safeName, safeText} from '../services/extensionName';
import {UNKNOWN_EXTENSION} from './quickInput';

// An Alert counts as a panel while it shows, so no card opens over it.
const showAlert = (title: string, message: string, buttons: (done: (accepted: boolean) => void) => AlertButton[]) => {
  const release = panelShown();
  return new Promise<boolean>(resolve => {
    let open = true;
    const done = (accepted: boolean) => {
      if (open) {
        open = false;
        release();
      }
      resolve(accepted);
    };
    Alert.alert(title, message, buttons(done), {cancelable: true, onDismiss: () => done(false)});
  });
};

const prompt = async (request: ExtensionRequest, title: string, text: string, accept: string) => {
  if (!(await whenUserAsks(request))) {
    return false;
  }
  await whenScreenFree();
  return showAlert(title, text, done => [
    {text: 'Cancel', style: 'cancel', onPress: () => done(false)},
    {text: accept, onPress: () => done(true)},
  ]);
};

const signIn = (reason: string, extensionName = UNKNOWN_EXTENSION, extensionId?: string): ExtensionRequest => ({
  extensionId,
  extensionName,
  kind: 'signin',
  reason,
});

const askConsent = (extensionName: string, provider: string, extensionId?: string) =>
  prompt(
    signIn(`Sign in with ${provider}`, extensionName, extensionId),
    `${extensionName}: sign in?`,
    `"${extensionName}" wants to sign in with ${provider}. It gets access to your ${provider} account.`,
    'Allow',
  );
const askContinue = (message: string) => prompt(signIn(message), 'Continue?', message, 'Continue');
const showDeviceCode = async (userCode: string, verificationUri: string) => {
  if (!(await whenUserAsks(signIn('Sign in with a code')))) {
    return false;
  }
  await whenScreenFree();
  return showAlert('Sign in with a code', `Code: ${userCode}\nOpen ${verificationUri} and enter the code.`, done => [
    {text: 'Cancel', style: 'cancel', onPress: () => done(false)},
    {
      text: 'Copy and open',
      onPress: () => {
        clipboard(userCode);
        openExternal(verificationUri).then(() => done(true), () => done(false));
      },
    },
  ]);
};

const isText = (...values: unknown[]) => values.every(v => typeof v === 'string');

export async function authConsent(args: any, confirm = askConsent): Promise<boolean> {
  if (!isText(args?.provider)) {
    return false;
  }
  const name = safeName(isText(args.extensionName) ? args.extensionName : UNKNOWN_EXTENSION);
  const id = isText(args.extensionId) ? args.extensionId : undefined;
  return confirm(name, args.provider, id);
}

export async function authContinue(args: any, confirm = askContinue): Promise<boolean> {
  return isText(args?.message) && confirm(safeText(args.message, 300));
}

export async function authDeviceCode(args: any, show = showDeviceCode): Promise<boolean> {
  return isText(args?.userCode, args?.verificationUri) && show(args.userCode, args.verificationUri);
}
