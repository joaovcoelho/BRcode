/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// MainThreadAuthentication: extensions get sign-in sessions after the user confirms once per extension.

import * as fs from 'fs';
import type {ExtHostAuthenticationShape} from '../../vendor/vscode/src/vs/workbench/api/common/extHost.protocol.js';
import type {Proxied} from '../../vendor/vscode/src/vs/workbench/services/extensions/common/proxyIdentifier.js';
import type {MainThreadHandlers} from './protocol';

type Ask = (name: string, args: unknown, timeoutMs: number) => Promise<unknown>;
type ExtHostAuth = Pick<Proxied<ExtHostAuthenticationShape>, '$getSessions' | '$createSession' | '$removeSession' | '$onDidChangeAuthenticationSessions'>;

const USER_TIMEOUT_MS = 10 * 60_000;

const providers = new Map<string, {label: string; supportsMultipleAccounts: boolean}>();
// `<provider>|<extension id>` pairs the user allowed; kept in a file so a restart does not ask again, as in VS Code.
let allowed = new Set<string>();

function loadAllowed(file: string): Set<string> {
  try {
    return new Set(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return new Set();
  }
}

export function authHandlers(
  ask: Ask,
  ext: () => ExtHostAuth,
  activate: (event: string) => Promise<void>,
  allowedFile?: string,
  log: (text: string) => void = () => {},
): MainThreadHandlers {
  if (allowedFile) {
    allowed = loadAllowed(allowedFile);
  }
  const saveAllowed = () => {
    if (!allowedFile) {
      return;
    }
    try {
      fs.writeFileSync(`${allowedFile}.tmp`, JSON.stringify([...allowed]));
      fs.renameSync(`${allowedFile}.tmp`, allowedFile);
    } catch (err) {
      log(`auth consent not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const ensure = async (id: string) => {
    if (!providers.has(id)) {
      await activate(`onAuthenticationRequest:${id}`);
    }
    if (!providers.has(id)) {
      throw new Error(`No authentication provider '${id}' is currently registered.`);
    }
  };
  return {
    'MainThreadAuthentication.$registerAuthenticationProvider': async (details: {id: string; label: string; supportsMultipleAccounts: boolean}) => {
      providers.set(details.id, {label: details.label, supportsMultipleAccounts: details.supportsMultipleAccounts});
    },
    'MainThreadAuthentication.$unregisterAuthenticationProvider': async (id: string) => {
      providers.delete(id);
    },
    'MainThreadAuthentication.$ensureProvider': ensure,
    'MainThreadAuthentication.$sendDidChangeSessions': async (providerId: string, _event: unknown) => {
      await ext().$onDidChangeAuthenticationSessions(providerId, providers.get(providerId)?.label ?? providerId);
    },
    'MainThreadAuthentication.$getSession': async (providerId, scopeListOrRequest, extensionId, extensionName, options) => {
      if (options.forceNewSession && options.createIfNone) {
        throw new Error('Invalid combination of options. Please remove one of the following: forceNewSession, createIfNone');
      }
      if (options.forceNewSession && options.silent) {
        throw new Error('Invalid combination of options. Please remove one of the following: forceNewSession, silent');
      }
      if (options.createIfNone && options.silent) {
        throw new Error('Invalid combination of options. Please remove one of the following: createIfNone, silent');
      }
      await ensure(providerId);
      const scopes = [...('wwwAuthenticate' in scopeListOrRequest ? scopeListOrRequest.fallbackScopes ?? [] : scopeListOrRequest)];
      const sessions = await ext().$getSessions(providerId, scopes, {account: options.account, authorizationServer: options.authorizationServer});
      const key = `${providerId}|${extensionId.toLowerCase()}`;
      if (!options.forceNewSession && sessions.length && allowed.has(key)) {
        return sessions[0];
      }
      if (options.createIfNone || options.forceNewSession) {
        const ok = await ask('authConsent', {extensionName, extensionId, provider: providers.get(providerId)?.label}, USER_TIMEOUT_MS);
        if (ok !== true) {
          throw new Error('User did not consent to login.');
        }
        const session = sessions.length && !options.forceNewSession
          ? sessions[0]
          : await ext().$createSession(providerId, scopes, {activateImmediate: true, account: options.account, authorizationServer: options.authorizationServer});
        allowed.add(key);
        saveAllowed();
        return session;
      }
      return undefined;
    },
    'MainThreadAuthentication.$getAccounts': async (providerId: string) => {
      await ensure(providerId);
      const sessions = await ext().$getSessions(providerId, undefined, {});
      return [...new Map(sessions.map(s => [s.account.id, s.account])).values()];
    },
    'MainThreadAuthentication.$removeSession': async (providerId: string, sessionId: string) => {
      await ext().$removeSession(providerId, sessionId);
      // shortcut: the session id does not name an extension, so every consent for the provider ends.
      for (const key of allowed) {
        if (key.startsWith(`${providerId}|`)) {
          allowed.delete(key);
        }
      }
      saveAllowed();
    },
    'MainThreadAuthentication.$showContinueNotification': async (message: string) =>
      (await ask('authContinue', {message}, USER_TIMEOUT_MS)) === true,
    'MainThreadAuthentication.$showDeviceCodeModal': async (userCode: string, verificationUri: string) =>
      (await ask('authDeviceCode', {userCode, verificationUri}, USER_TIMEOUT_MS)) === true,
  };
}
