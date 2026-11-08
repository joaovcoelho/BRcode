/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {showNextRequest, usePanels} from '../../services/panels';
import {clearPrompts, dismissCard, inputBox, progress, quickPick, useExtensionPrompts} from '../quickInput';

const tick = () => new Promise(resolve => setImmediate(resolve));

let next = 1;
const id = () => next++;
const send = jest.fn();

beforeEach(() => {
  send.mockReset();
  useExtensionPrompts.setState({prompt: undefined, progress: {}});
  usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}});
});

async function tap() {
  await tick();
  showNextRequest();
  await tick();
}

test('quickPick drops invalid items, strips icons and sets the prompt', async () => {
  void quickPick({id: id(), items: [{handle: 1, label: '$(file) A'}, {handle: 'x', label: 'B'}, {handle: 3}]}, send);
  await tap();
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect(prompt.kind).toBe('pick');
  expect(prompt.items).toHaveLength(1);
  expect(prompt.items[0]).toMatchObject({handle: 1, label: 'A'});
});

test('a prompt opens only after the user taps the request', async () => {
  void inputBox({id: id()}, send);
  await tick();
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(usePanels.getState().waiting).toHaveLength(1);
  await tap();
  expect(useExtensionPrompts.getState().prompt?.kind).toBe('input');
});

test('a request older than the sidecar wait tells the sidecar to hide and does not open', async () => {
  const cardId = id();
  const answer = inputBox({id: cardId}, send);
  await tick();
  showNextRequest(Date.now() + 11 * 60_000);
  await answer;
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(send).toHaveBeenCalledWith(cardId, {event: 'hide'});
});

test('progress done removes the handle', () => {
  progress({handle: 1, title: 'T'});
  progress({handle: 1, message: 'M'});
  expect(useExtensionPrompts.getState().progress[1]).toEqual({title: 'T', message: 'M'});
  progress({handle: 1, done: true});
  expect(useExtensionPrompts.getState().progress).toEqual({});
});

test('reason defaults per kind and the password kind', async () => {
  void quickPick({id: id(), items: []}, send);
  void quickPick({id: id(), title: 'Pick one', placeHolder: 'ph', items: []}, send);
  void inputBox({id: id()}, send);
  void inputBox({id: id(), password: true}, send);
  void inputBox({id: id(), prompt: 'Token', title: 'T', password: true}, send);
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
  void inputBox({id: id(), extensionId: 'a.b', extensionName: 'Named'}, send);
  void inputBox({id: id()}, send);
  await tick();
  const [named, unnamed] = usePanels.getState().waiting.map(w => w.request);
  expect([named.extensionId, named.extensionName]).toEqual(['a.b', 'Named']);
  expect(unnamed.extensionName).toBe('An extension');
});

test('a 500 character extension name is capped before it reaches the store', async () => {
  void inputBox({id: id(), extensionId: 'a.b', extensionName: 'x'.repeat(500)}, send);
  await tick();
  const {extensionName} = usePanels.getState().waiting[0].request;
  expect(extensionName).toHaveLength(60);
});

test('a second prompt waits until the first is closed by the sidecar', async () => {
  const [one, two] = [id(), id()];
  void inputBox({id: one, extensionId: 'a.b'}, send);
  void inputBox({id: two, extensionId: 'a.b'}, send);
  await tick();
  showNextRequest();
  showNextRequest();
  await tick();
  expect((useExtensionPrompts.getState().prompt as any).id).toBe(one);
  void inputBox({id: one, closed: true}, send);
  await tick();
  expect((useExtensionPrompts.getState().prompt as any).id).toBe(two);
});

test('an update for the open card replaces its state; an update after it closed is ignored', async () => {
  const cardId = id();
  void quickPick({id: cardId, items: [{handle: 1, label: 'A'}], step: 1, totalSteps: 3}, send);
  await tap();
  void quickPick({id: cardId, items: [{handle: 1, label: 'A'}], step: 2, totalSteps: 3, buttons: [{handle: -1}], validationMessage: 'Bad', severity: 2}, send);
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect([prompt.step, prompt.back, prompt.validation]).toEqual([2, true, {message: 'Bad', severity: 2}]);
  void quickPick({id: cardId, closed: true}, send);
  void quickPick({id: cardId, items: []}, send);
  await tick();
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
});

test('separators stay in the list and a password value is never kept', async () => {
  void quickPick({id: id(), items: [{separator: true, label: 'Group'}, {handle: 1, label: 'A'}]}, send);
  await tap();
  expect((useExtensionPrompts.getState().prompt as any).items[0]).toEqual({separator: true, label: 'Group'});
  void inputBox({id: id(), password: true, value: 'secret'}, send);
  await tick();
  showNextRequest();
  useExtensionPrompts.setState({prompt: undefined});
  await tick();
  expect(JSON.stringify(useExtensionPrompts.getState().prompt)).not.toContain('secret');
});

test('prompt text loses bidi marks and is capped', async () => {
  void inputBox({id: id(), title: `a‮b${'x'.repeat(500)}`}, send);
  await tap();
  const prompt = useExtensionPrompts.getState().prompt as any;
  expect(prompt.title).not.toContain('‮');
  expect(prompt.title.length).toBe(300);
});

test('the sidecar closing a card the user never opened withdraws its chip entry', async () => {
  const cardId = id();
  void inputBox({id: cardId, extensionId: 'a.b'}, send);
  await tick();
  expect(usePanels.getState().waiting).toHaveLength(1);
  void inputBox({id: cardId, closed: true}, send);
  await tick();
  expect(usePanels.getState().waiting).toHaveLength(0);
  expect(useExtensionPrompts.getState().prompt).toBeUndefined();
  expect(send).not.toHaveBeenCalled();
});

test('after a host restart a reused card id opens again', async () => {
  const cardId = id();
  void inputBox({id: cardId}, send);
  await tap();
  dismissCard(useExtensionPrompts.getState().prompt as any);
  void inputBox({id: cardId}, send);
  await tick();
  expect(useExtensionPrompts.getState().prompt).toBeUndefined(); // closed ids stay closed within one host
  clearPrompts();
  void inputBox({id: cardId}, send);
  await tap();
  expect((useExtensionPrompts.getState().prompt as any).id).toBe(cardId);
});

test('clearPrompts withdraws waiting chip entries of the old host', async () => {
  void inputBox({id: id(), extensionId: 'a.b'}, send);
  await tick();
  expect(usePanels.getState().waiting).toHaveLength(1);
  clearPrompts();
  expect(usePanels.getState().waiting).toHaveLength(0);
});
