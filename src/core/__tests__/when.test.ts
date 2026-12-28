/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {evaluateWhen} from '../when';

const keys: Record<string, string | boolean> = {on: true, off: false, name: 'x'};
const get = (key: string) => keys[key] ?? null;

test.each([
  [undefined, true],
  ['on', true],
  ['off', false],
  ['!off', true],
  ['!never.set', true],
  ['on && !off', true],
  ['on && off', false],
  ['off || on', true],
  ["name == 'x'", true],
  ['name == y', false],
  ['name != y', true],
  ['never.set == x', false],
])('%s is %s', (expression, expected) => {
  expect(evaluateWhen(expression as string | undefined, get)).toBe(expected);
});

test('a condition it cannot read counts as true, so the view stays reachable', () => {
  expect(evaluateWhen('off && (on || name =~ /x/)', get)).toBe(true);
});
