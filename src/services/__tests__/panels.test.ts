/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {hideChip, panelShown, showRequest, usePanels, whenScreenFree, whenUserAsks, type ExtensionRequest, userActed} from '../panels';

test('an extension prompt waits until every app panel is closed', async () => {
  const closeDeviceCheck = panelShown();
  const closePalette = panelShown();
  let free = false;
  const waiting = whenScreenFree().then(() => {
    free = true;
  });
  closeDeviceCheck();
  await Promise.resolve();
  expect(free).toBe(false);
  closePalette();
  await waiting;
  expect(free).toBe(true);
});

test('with no panel open the prompt shows at once', async () => {
  await expect(whenScreenFree()).resolves.toBeUndefined();
});

const REQUEST: ExtensionRequest = {extensionId: 'a.b', extensionName: 'Ext', kind: 'text', reason: 'Enter text'};

beforeEach(() => usePanels.setState({open: 0, waiting: [], chipHidden: false, direct: {until: 0}}));

test('hiding the chip keeps the request; a new request shows the chip again', () => {
  void whenUserAsks(REQUEST);
  hideChip();
  expect(usePanels.getState().chipHidden).toBe(true);
  expect(usePanels.getState().waiting).toHaveLength(1);
  void whenUserAsks(REQUEST);
  expect(usePanels.getState().chipHidden).toBe(false);
});

test('showRequest opens that request only', async () => {
  const first = whenUserAsks(REQUEST);
  const second = whenUserAsks(REQUEST);
  showRequest(usePanels.getState().waiting[1].id);
  await expect(second).resolves.toBe(true);
  expect(usePanels.getState().waiting).toHaveLength(1);
  showRequest(usePanels.getState().waiting[0].id);
  await expect(first).resolves.toBe(true);
});

test('an expired request resolves false', async () => {
  const answer = whenUserAsks(REQUEST);
  showRequest(usePanels.getState().waiting[0].id, Date.now() + 11 * 60_000);
  await expect(answer).resolves.toBe(false);
});

test('right after the user acts on an extension, its next prompt opens at once', async () => {
  userActed('pub.notes');
  await expect(whenUserAsks({extensionId: 'pub.notes', extensionName: 'Notes', kind: 'text', reason: 'Title'})).resolves.toBe(true);
  void whenUserAsks({extensionId: 'pub.other', extensionName: 'Other', kind: 'text', reason: 'Key'});
  expect(usePanels.getState().waiting).toHaveLength(1);
});

test('the direct window closes after 30 seconds', () => {
  userActed('pub.notes', Date.now() - 31_000);
  void whenUserAsks({extensionId: 'pub.notes', extensionName: 'Notes', kind: 'text', reason: 'Title'});
  expect(usePanels.getState().waiting).toHaveLength(1);
});

test('a fourth waiting request from one extension drops the oldest', async () => {
  const request = {extensionId: 'pub.notes', extensionName: 'Notes', kind: 'text' as const, reason: 'r'};
  const first = whenUserAsks(request);
  void whenUserAsks(request);
  void whenUserAsks(request);
  void whenUserAsks(request);
  await expect(first).resolves.toBe(false);
  expect(usePanels.getState().waiting).toHaveLength(3);
});
