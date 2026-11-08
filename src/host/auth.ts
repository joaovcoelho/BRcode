/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// Sign-in prompts for extension authentication (src/sidecar/auth.ts asks through hostRequest).

import {Alert} from 'react-native';
import {clipboard, openExternal} from './app';
import {whenScreenFree, whenUserAsks, type ExtensionRequest} from '../services/panels';
import {safeName} from '../services/extensionName';
import {UNKNOWN_EXTENSION} from './quickInput';

const prompt = async (request: ExtensionRequest, title: string, text: string, accept: string) => {
  if (!(await whenUserAsks(request))) {
    return false;
  }
  await whenScreenFree();
  return new Promise<boolean>(resolve =>
    Alert.alert(title, text, [
      {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
      {text: accept, onPress: () => resolve(true)},
    ], {cancelable: true, onDismiss: () => resolve(false)}),
  );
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
  return new Promise<boolean>(resolve =>
    Alert.alert('Sign in with a code', `Code: ${userCode}\nOpen ${verificationUri} and enter the code.`, [
      {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
      {
        text: 'Copy and open',
        onPress: () => {
          clipboard(userCode);
          openExternal(verificationUri).then(() => resolve(true), () => resolve(false));
        },
      },
    ], {cancelable: true, onDismiss: () => resolve(false)}),
  );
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
  return isText(args?.message) && confirm(args.message);
}

export async function authDeviceCode(args: any, show = showDeviceCode): Promise<boolean> {
  return isText(args?.userCode, args?.verificationUri) && show(args.userCode, args.verificationUri);
}
