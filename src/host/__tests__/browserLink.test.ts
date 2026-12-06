/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../app', () => ({openExternal: jest.fn(async () => undefined)}));

import {Alert} from 'react-native';
import {openExternal} from '../app';
import {openInBrowser} from '../browserLink';

const open = openExternal as jest.Mock;
const URL = 'https://github.com/login/device?code=SECRET';

beforeEach(() => open.mockClear());

test('only http and https links are offered', async () => {
  const confirm = jest.fn(async () => true);
  for (const bad of ['file:///etc/passwd', 'intent://x#Intent;end', 'javascript:alert(1)', 'https://a b', 'https://a\x1b[0m']) {
    await expect(openInBrowser(bad, confirm)).resolves.toBe(false);
  }
  expect(confirm).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});

test('the link opens only after the user says yes', async () => {
  await expect(openInBrowser(URL, jest.fn(async () => false))).resolves.toBe(false);
  expect(open).not.toHaveBeenCalled();
  await expect(openInBrowser(URL, jest.fn(async () => true))).resolves.toBe(true);
  expect(open).toHaveBeenCalledWith(URL);
});

// A native Alert button has no accessibilityLabel prop: its text is the label `android layout` reads.
test('the dialog shows no query and a second request waits for the first', async () => {
  const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const first = openInBrowser(URL);
  await expect(openInBrowser(URL)).resolves.toBe(false);
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0][0]).toBe('Open in browser?');
  expect(spy.mock.calls[0][1]).toBe('https://github.com/login/device');
  const buttons = spy.mock.calls[0][2] as {text: string; onPress: () => void}[];
  expect(buttons.map(b => b.text)).toEqual(['Cancel', 'Open']);
  buttons[1].onPress();
  await expect(first).resolves.toBe(true);
  spy.mockRestore();
});
