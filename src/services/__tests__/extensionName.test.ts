/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {safeName, shortName} from '../extensionName';

test('a 200 character name is cut to 60 and ends with an ellipsis', () => {
  const name = safeName('a'.repeat(200));
  expect(name).toHaveLength(60);
  expect(name.endsWith('…')).toBe(true);
});

test('control characters and newlines are removed', () => {
  expect(safeName('Ab\u0000c\nd\r\n e\u007f')).toBe('Abc d e');
});

test('a short name is unchanged', () => {
  expect(safeName('Claude Code')).toBe('Claude Code');
  expect(shortName('Claude Code')).toBe('Claude Code');
});

test('shortName cuts at 22', () => {
  expect(shortName('x'.repeat(40))).toBe(`${'x'.repeat(21)}…`);
});
