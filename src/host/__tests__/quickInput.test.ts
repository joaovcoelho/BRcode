/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {inputBox, progress, quickPick, useExtensionPrompts} from '../quickInput';

const tick = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => useExtensionPrompts.setState({prompt: undefined, progress: {}}));

test('quickPick drops invalid items, strips icons and sets the prompt', async () => {
  void quickPick({items: [{handle: 1, label: '$(file) A'}, {handle: 'x', label: 'B'}, {handle: 3}]});
  await tick();
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect(prompt.kind).toBe('pick');
  expect(prompt.items).toEqual([{handle: 1, label: 'A'}]);
});

test('a second prompt resolves the first with undefined', async () => {
  const first = quickPick({items: []});
  void inputBox({});
  await expect(first).resolves.toBeUndefined();
  await tick();
  expect(useExtensionPrompts.getState().prompt?.kind).toBe('input');
});

test('progress done removes the handle', () => {
  progress({handle: 1, title: 'T'});
  progress({handle: 1, message: 'M'});
  expect(useExtensionPrompts.getState().progress[1]).toEqual({title: 'T', message: 'M'});
  progress({handle: 1, done: true});
  expect(useExtensionPrompts.getState().progress).toEqual({});
});
