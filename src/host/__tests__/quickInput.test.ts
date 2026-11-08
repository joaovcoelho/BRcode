/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {showNextRequest, usePanels} from '../../services/panels';
import {inputBox, progress, quickPick, useExtensionPrompts} from '../quickInput';

const tick = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  useExtensionPrompts.setState({prompt: undefined, progress: {}});
  usePanels.setState({open: 0, waiting: []});
});

async function tap() {
  await tick();
  showNextRequest();
  await tick();
}

test('quickPick drops invalid items, strips icons and sets the prompt', async () => {
  void quickPick({items: [{handle: 1, label: '$(file) A'}, {handle: 'x', label: 'B'}, {handle: 3}]});
  await tap();
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect(prompt.kind).toBe('pick');
  expect(prompt.items).toEqual([{handle: 1, label: 'A'}]);
});

test('a prompt opens only after the user taps the request', async () => {
  void inputBox({});
  await tick();
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(usePanels.getState().waiting).toHaveLength(1);
  await tap();
  expect(useExtensionPrompts.getState().prompt?.kind).toBe('input');
});

test('a request older than the sidecar wait answers undefined without opening', async () => {
  const answer = inputBox({});
  await tick();
  showNextRequest(Date.now() + 11 * 60_000);
  await expect(answer).resolves.toBeUndefined();
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
});

test('progress done removes the handle', () => {
  progress({handle: 1, title: 'T'});
  progress({handle: 1, message: 'M'});
  expect(useExtensionPrompts.getState().progress[1]).toEqual({title: 'T', message: 'M'});
  progress({handle: 1, done: true});
  expect(useExtensionPrompts.getState().progress).toEqual({});
});
