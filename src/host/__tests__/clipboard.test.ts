/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../app', () => ({clipboard: jest.fn()}));

import {clipboard} from '../app';
import {clipboardRead, clipboardWrite} from '../clipboard';

const native = clipboard as jest.Mock;

beforeEach(() => native.mockReset());

test('a read returns the native clipboard text', () => {
  native.mockReturnValue('copied');
  expect(clipboardRead()).toBe('copied');
  expect(native).toHaveBeenCalledWith();
});

test('a write sends the text to the native clipboard', () => {
  clipboardWrite('hello');
  expect(native).toHaveBeenCalledWith('hello');
});

test('a write of a non-string is refused and never reaches the native clipboard', () => {
  expect(() => clipboardWrite({text: 'x'})).toThrow('string');
  expect(() => clipboardWrite(undefined)).toThrow('string');
  expect(native).not.toHaveBeenCalled();
});
