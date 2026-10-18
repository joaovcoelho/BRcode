/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {fnv, isMark, markText} from '../overlays/marks';

test('the mark decodes to the credit line and only an exact phrase opens it', () => {
  expect(markText()).toMatch(/^If you were going to use my .* Joao V\. Coelho \(@joaovcoelho\) :D$/);
  expect(fnv('a')).toBe(0xe40c292c);
  expect(isMark('')).toBe(false);
  expect(isMark('Device Check')).toBe(false);
});
