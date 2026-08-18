/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {chromeTokens, DEFAULT_COLOR_THEME} from '../themes';

test('default chrome tokens stay VS Code dark until a theme says otherwise', () => {
  expect(DEFAULT_COLOR_THEME).toBe('Default Dark Modern');
  expect(chromeTokens()).toEqual({bg: '#1e1e1e', accent: '#007acc'});
  expect(chromeTokens('Default Dark Modern')).toEqual({bg: '#1e1e1e', accent: '#007acc'});
  expect(chromeTokens('unknown')).toEqual({bg: '#1e1e1e', accent: '#007acc'});
});
