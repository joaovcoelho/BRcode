/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {bootServices, disposeServices} from '../../core';
import {registerCommands} from '../../core/commands';
import {executeCommand} from '../commands';
import {appendOutput, clearOutput, getOutput, outputAvailable, registerOutput} from '../output';

describe('output', () => {
  beforeEach(() => {
    disposeServices();
    bootServices();
    registerCommands();
    registerOutput();
  });

  afterEach(() => {
    disposeServices();
  });

  test('fixture append is visible utf8', () => {
    appendOutput('fixture', 'hello from fixture\n');
    expect(getOutput()).toEqual({name: 'fixture', text: 'hello from fixture\n'});
    expect(outputAvailable()).toBe(true);
  });

  test('show command returns channel text', async () => {
    appendOutput('fixture', 'hello from fixture\n');
    await expect(executeCommand('workbench.action.output.show')).resolves.toBe(
      'hello from fixture\n',
    );
  });

  test('clear command empties the buffer', async () => {
    appendOutput('fixture', 'hello from fixture\n');
    await expect(executeCommand('workbench.action.output.clear')).resolves.toBe('');
    expect(getOutput().text).toBe('');
  });

  test('host not ready is unavailable empty', () => {
    disposeServices();
    expect(outputAvailable()).toBe(false);
    expect(getOutput()).toEqual({name: '', text: ''});
    clearOutput();
  });
});
