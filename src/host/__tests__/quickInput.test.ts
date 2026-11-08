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
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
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

test('reason defaults per kind and the password kind', async () => {
  void quickPick({items: []});
  void quickPick({title: 'Pick one', placeHolder: 'ph', items: []});
  void inputBox({});
  void inputBox({password: true});
  void inputBox({prompt: 'Token', title: 'T', password: true});
  await tick();
  const requests = usePanels.getState().waiting.map(w => [w.request.kind, w.request.reason]);
  expect(requests).toEqual([
    ['pick', 'Choose an option'],
    ['pick', 'Pick one'],
    ['text', 'Enter text'],
    ['password', 'Enter a password'],
    ['password', 'Token'],
  ]);
});

test('the request names the extension, or "An extension" when it is missing', async () => {
  void inputBox({extensionId: 'a.b', extensionName: 'Named'});
  void inputBox({});
  await tick();
  const [named, unnamed] = usePanels.getState().waiting.map(w => w.request);
  expect([named.extensionId, named.extensionName]).toEqual(['a.b', 'Named']);
  expect(unnamed.extensionName).toBe('An extension');
});

test('a 500 character extension name is capped before it reaches the store', async () => {
  void inputBox({extensionId: 'a.b', extensionName: 'x'.repeat(500)});
  await tick();
  const {extensionName} = usePanels.getState().waiting[0].request;
  expect(extensionName).toHaveLength(60);
});

test('a second prompt waits until the first is answered', async () => {
  const first = inputBox({extensionId: 'a.b'});
  const second = inputBox({extensionId: 'a.b'});
  await tick();
  showNextRequest();
  showNextRequest();
  await tick();
  const one = useExtensionPrompts.getState().prompt as any;
  expect(one.kind).toBe('input');
  one.resolve('x');
  useExtensionPrompts.setState({prompt: undefined});
  await expect(first).resolves.toBe('x');
  await tick();
  const two = useExtensionPrompts.getState().prompt as any;
  expect(two).toBeDefined();
  two.resolve('y');
  await expect(second).resolves.toBe('y');
});

test('prompt text loses bidi marks and is capped', async () => {
  void inputBox({title: `a‮b${'x'.repeat(500)}`});
  await tap();
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect(prompt.title).not.toContain('‮');
  expect(prompt.title.length).toBe(300);
});
