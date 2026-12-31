/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// US2: what the Google Play edition says when an extension's program is refused.

import {ToastAndroid} from 'react-native';

jest.mock('react-native', () => ({ToastAndroid: {show: jest.fn(), LONG: 1}}));
const mockShow = jest.fn();
const mockOpen = jest.fn();
jest.mock('../app', () => ({openExternal: (url: string) => mockOpen(url)}));
jest.mock('../extensions', () => ({ANTIGRAVITY_ID: 'google.google-antigravity'}));
jest.mock('../messages', () => ({showMessage: (args: unknown) => mockShow(args)}));

import {getAntigravityApp, nativeRefused} from '../nativeNotice';

const PAGE = 'https://play.google.com/store/apps/details?id=com.google.android.apps.antigravity';

beforeEach(() => {
  mockShow.mockReset().mockResolvedValue(undefined);
  mockOpen.mockReset().mockResolvedValue(undefined);
});

test('six refused starts of one extension create one warning (US2-AC1, AC3)', async () => {
  for (let i = 0; i < 6; i++) {
    await nativeRefused({id: 'anthropic.claude-code', name: 'Claude Code for VS Code'});
  }
  expect(mockShow.mock.calls).toEqual([
    [{severity: 2, extensionId: 'anthropic.claude-code', extensionName: 'Claude Code for VS Code', items: [], message: 'Claude Code for VS Code tried to start a program that the Google Play edition cannot run.'}],
  ]);
});

test("Antigravity's warning names the app, and its button opens it in Google Play (US2-AC2)", async () => {
  mockShow.mockResolvedValue(0);
  await nativeRefused({id: 'Google.google-antigravity', name: 'Google Antigravity'});
  expect(mockShow).toHaveBeenCalledWith(
    expect.objectContaining({
      message: "Google Antigravity needs a program (agy) that the Google Play edition cannot run. Google's Antigravity app controls an agent on your computer or in Google's cloud.",
      items: [{title: 'Get Antigravity app', handle: 0}],
    }),
  );
  expect(mockOpen).toHaveBeenCalledWith(PAGE);
});

test('when Google Play cannot open, BRcode says so (US2-AC4)', async () => {
  mockOpen.mockRejectedValue(new Error('no activity'));
  await getAntigravityApp();
  expect(ToastAndroid.show).toHaveBeenCalledWith('Could not open Google Play.', ToastAndroid.LONG);
});
