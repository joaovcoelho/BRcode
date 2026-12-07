/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../app', () => ({openExternal: jest.fn()}));
jest.mock('../commands', () => ({executeCommand: jest.fn(), setContext: jest.fn()}));
jest.mock('../extHost', () => ({RESTART_EXT_HOST_COMMAND_ID: 'restart.id'}));

import {bootServices, disposeServices} from '../../core';
import {memoryFs, registerConfiguration} from '../../core/configuration';
import {openExternal} from '../app';
import {executeCommand, setContext} from '../commands';
import {setContextRequest, workbenchCommand} from '../workbench';

beforeEach(() => {
  jest.clearAllMocks();
  bootServices();
});

afterEach(() => disposeServices());

test('opening a file passes its uri and line to the app', async () => {
  await workbenchCommand({id: '_workbench.open', args: ['file:///w/a.ts', [1, {selection: {startLineNumber: 7}}]]});
  expect(executeCommand).toHaveBeenCalledWith('brcode.openFile', ['file:///w/a.ts', 7]);
});

test('the user settings file is never opened for the extension host', async () => {
  registerConfiguration({fs: memoryFs(), userDataPath: '/data/user', posixRoot: ''});
  for (const id of ['_workbench.open', 'vscode.open']) {
    await expect(workbenchCommand({id, args: ['file:///data/user/user-settings.json']})).rejects.toThrow(
      'not available to extensions',
    );
  }
  for (const uri of [
    'file:///data//user/user-settings.json',
    'file:///data/user/./user-settings.json',
    'FILE:///data/user/user-settings.json',
    'File://data/user/../user/user-settings.json',
  ]) {
    await expect(workbenchCommand({id: 'vscode.open', args: [uri]})).rejects.toThrow('not available to extensions');
  }
  await expect(workbenchCommand({id: '_workbench.diff', args: ['file:///w/a', 'file:///data/user/user-settings.json']})).rejects.toThrow();
  expect(executeCommand).not.toHaveBeenCalled();
});

test('opening an http link goes to the browser and another scheme is ignored', async () => {
  await workbenchCommand({id: 'vscode.open', args: ['https://a.example']});
  expect(openExternal).toHaveBeenCalledWith('https://a.example');
  await workbenchCommand({id: 'vscode.open', args: ['command:evil']});
  expect(executeCommand).not.toHaveBeenCalled();
});

test('a diff opens the right side', async () => {
  await workbenchCommand({id: '_workbench.diff', args: ['file:///w/a', 'file:///w/b']});
  expect(executeCommand).toHaveBeenCalledWith('brcode.openFile', ['file:///w/b', 0]);
});

test('settings, reload, palette and view ids map to app commands', async () => {
  await workbenchCommand({id: 'workbench.action.openSettings', args: []});
  expect(executeCommand).toHaveBeenLastCalledWith('workbench.action.openSettings');
  await workbenchCommand({id: 'workbench.action.reloadWindow', args: []});
  expect(executeCommand).toHaveBeenLastCalledWith('restart.id');
  await workbenchCommand({id: 'workbench.action.showCommands', args: []});
  expect(executeCommand).toHaveBeenLastCalledWith('brcode.showPalette');
  await workbenchCommand({id: 'codex.chat.focus', args: []});
  expect(executeCommand).toHaveBeenLastCalledWith('brcode.showExtensionViews');
  await workbenchCommand({id: 'workbench.view.extension.codex'});
  expect(executeCommand).toHaveBeenLastCalledWith('brcode.showExtensionViews');
});

test('an unknown id rejects', async () => {
  await expect(workbenchCommand({id: 'other.thing', args: []})).rejects.toThrow('unknown command');
});

test('setContext stores the key and value in the app', () => {
  setContextRequest({key: 'k', value: 'file:///w'});
  expect(setContext).toHaveBeenCalledWith('k', 'file:///w');
  expect(() => setContextRequest({key: 3})).toThrow('bad key');
});
