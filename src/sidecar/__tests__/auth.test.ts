/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

/// <reference types="node" />

export {};

type Handlers = Record<string, (...args: any[]) => Promise<any>>;

const GET = 'MainThreadAuthentication.$getSession';
const SESSION = {id: 's1', account: {id: 'a1', label: 'one'}};

function setup(answer: unknown = true, allowedFile?: string) {
  let mod: any;
  jest.isolateModules(() => {
    mod = require('../auth');
  });
  const ask = jest.fn(async () => answer);
  const ext = {
    $getSessions: jest.fn(async () => [] as any[]),
    $createSession: jest.fn(async () => SESSION),
    $removeSession: jest.fn(),
    $onDidChangeAuthenticationSessions: jest.fn(),
  };
  const activate = jest.fn(async () => {});
  const h: Handlers = mod.authHandlers(ask, () => ext, activate, allowedFile);
  const register = () => h['MainThreadAuthentication.$registerAuthenticationProvider']({id: 'p', label: 'P', supportsMultipleAccounts: false});
  return {ask, ext, activate, h, register};
}

test('a session for an unregistered provider activates it and throws when it stays unregistered', async () => {
  const {h, activate} = setup();
  await expect(h[GET]('p', [], 'e', 'E', {})).rejects.toThrow("No authentication provider 'p' is currently registered.");
  expect(activate).toHaveBeenCalledWith('onAuthenticationRequest:p');
});

test('createIfNone asks the user, creates the session and returns it', async () => {
  const {h, ask, ext, register} = setup();
  await register();
  await expect(h[GET]('p', ['read'], 'e', 'E', {createIfNone: true})).resolves.toBe(SESSION);
  expect(ask).toHaveBeenCalledWith('authConsent', {extensionName: 'E', extensionId: 'e', provider: 'P'}, 600000);
  expect(ext.$createSession).toHaveBeenCalledWith('p', ['read'], {activateImmediate: true, account: undefined, authorizationServer: undefined});
});

test('the authorization server reaches the provider on get and create', async () => {
  const {h, ext, register} = setup();
  await register();
  const authorizationServer = {scheme: 'https', authority: 'login.example', path: '/'};
  await h[GET]('p', ['read'], 'e', 'E', {createIfNone: true, authorizationServer});
  expect(ext.$getSessions).toHaveBeenCalledWith('p', ['read'], {account: undefined, authorizationServer});
  expect(ext.$createSession).toHaveBeenCalledWith('p', ['read'], {activateImmediate: true, account: undefined, authorizationServer});
});

test('a challenge request asks for its fallback scopes, or for none', async () => {
  const {h, ext, register} = setup();
  await register();
  await h[GET]('p', {wwwAuthenticate: 'Bearer', fallbackScopes: ['read']}, 'e', 'E', {silent: true});
  await h[GET]('p', {wwwAuthenticate: 'Bearer'}, 'e', 'E', {silent: true});
  expect(ext.$getSessions.mock.calls.map((c: unknown[]) => c[1])).toEqual([['read'], []]);
});

test('a silent get after consent returns the session without asking', async () => {
  const {h, ask, ext, register} = setup();
  await register();
  await h[GET]('p', ['read'], 'e', 'E', {createIfNone: true});
  ext.$getSessions.mockResolvedValue([SESSION]);
  ask.mockClear();
  await expect(h[GET]('p', ['read'], 'E', 'E', {silent: true})).resolves.toBe(SESSION);
  expect(ask).not.toHaveBeenCalled();
});

test('another extension gets no session silently', async () => {
  const {h, ext, register} = setup();
  await register();
  await h[GET]('p', ['read'], 'e', 'E', {createIfNone: true});
  ext.$getSessions.mockResolvedValue([SESSION]);
  await expect(h[GET]('p', ['read'], 'other', 'O', {silent: true})).resolves.toBeUndefined();
});

test('a refused consent throws and creates nothing', async () => {
  const {h, ext, register} = setup(false);
  await register();
  await expect(h[GET]('p', [], 'e', 'E', {createIfNone: true})).rejects.toThrow('User did not consent to login.');
  expect(ext.$createSession).not.toHaveBeenCalled();
});

test('createIfNone with silent throws the vendor error', async () => {
  const {h} = setup();
  await expect(h[GET]('p', [], 'e', 'E', {createIfNone: true, silent: true})).rejects.toThrow(
    'Invalid combination of options. Please remove one of the following: createIfNone, silent',
  );
});

test('getAccounts returns each account once', async () => {
  const {h, ext, register} = setup();
  await register();
  ext.$getSessions.mockResolvedValue([SESSION, {id: 's2', account: SESSION.account}]);
  await expect(h['MainThreadAuthentication.$getAccounts']('p')).resolves.toEqual([SESSION.account]);
});

test('the device code modal returns true only when the host answers true', async () => {
  const yes = setup(true);
  await expect(yes.h['MainThreadAuthentication.$showDeviceCodeModal']('C', 'https://a.example')).resolves.toBe(true);
  const no = setup('yes');
  await expect(no.h['MainThreadAuthentication.$showDeviceCodeModal']('C', 'https://a.example')).resolves.toBe(false);
});

test('an allowed sign-in is remembered across app restarts', async () => {
  const fs = require('fs');
  const file = require('path').join(fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'auth-')), 'auth-allowed.json');
  const first = setup(true, file);
  await first.register();
  await first.h[GET]('p', ['read'], 'pub.ext', 'Ext', {createIfNone: true});
  const restarted = setup(true, file);
  await restarted.register();
  restarted.ext.$getSessions.mockResolvedValue([SESSION]);
  await expect(restarted.h[GET]('p', ['read'], 'pub.ext', 'Ext', {silent: true})).resolves.toBe(SESSION);
  expect(restarted.ask).not.toHaveBeenCalled();
});

test('a consent file that cannot be written is logged and the session still returns', async () => {
  let mod: any;
  jest.isolateModules(() => {
    mod = require('../auth');
  });
  const log = jest.fn();
  const ext = {$getSessions: jest.fn(async () => [] as any[]), $createSession: jest.fn(async () => SESSION), $removeSession: jest.fn(), $onDidChangeAuthenticationSessions: jest.fn()};
  const h: Handlers = mod.authHandlers(jest.fn(async () => true), () => ext, jest.fn(async () => {}), '/nonexistent-dir/auth-allowed.json', log);
  await h['MainThreadAuthentication.$registerAuthenticationProvider']({id: 'p', label: 'P', supportsMultipleAccounts: false});
  await expect(h[GET]('p', ['read'], 'pub.ext', 'Ext', {createIfNone: true})).resolves.toBe(SESSION);
  expect(log).toHaveBeenCalledWith(expect.stringContaining('auth consent not saved'));
});

test('removing a session revokes the stored consent', async () => {
  const {h, ext, ask, register} = setup();
  await register();
  await h[GET]('p', ['read'], 'pub.ext', 'Ext', {createIfNone: true});
  await h['MainThreadAuthentication.$removeSession']('p', 's1');
  ext.$getSessions.mockResolvedValue([SESSION]);
  ask.mockClear();
  await h[GET]('p', ['read'], 'pub.ext', 'Ext', {createIfNone: true});
  expect(ask).toHaveBeenCalled();
});
