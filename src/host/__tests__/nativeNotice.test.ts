/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// US2: what the Google Play edition says when an extension's program is refused.

const mockShow = jest.fn();
jest.mock('../messages', () => ({showMessage: (args: unknown) => mockShow(args)}));

import {nativeRefused} from '../nativeNotice';

beforeEach(() => {
  mockShow.mockReset().mockResolvedValue(undefined);
});

test('six refused starts of one extension create one warning (US2-AC1, AC3)', async () => {
  for (let i = 0; i < 6; i++) {
    await nativeRefused({id: 'anthropic.claude-code', name: 'Claude Code for VS Code'});
  }
  expect(mockShow.mock.calls).toEqual([
    [{severity: 2, extensionId: 'anthropic.claude-code', extensionName: 'Claude Code for VS Code', items: [], message: 'Claude Code for VS Code tried to start a program that the Google Play edition cannot run.'}],
  ]);
});

test('Antigravity gets the same words as any other extension, with no other app named and no button (US2-AC2)', async () => {
  await nativeRefused({id: 'Google.google-antigravity', name: 'Google Antigravity'});
  expect(mockShow).toHaveBeenCalledWith(
    expect.objectContaining({message: 'Google Antigravity tried to start a program that the Google Play edition cannot run.', items: []}),
  );
});
