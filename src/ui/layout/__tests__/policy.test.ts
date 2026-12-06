/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {resolveLayoutMode} from '../policy';

const PHONE_PORTRAIT = {width: 411, height: 914};
const PHONE_LANDSCAPE = {width: 914, height: 411};
const TABLET_LANDSCAPE = {width: 1280, height: 800};
const TABLET_PORTRAIT = {width: 800, height: 1280};

describe('resolveLayoutMode', () => {
  test.each([PHONE_PORTRAIT, PHONE_LANDSCAPE, TABLET_LANDSCAPE, TABLET_PORTRAIT])(
    'an explicit setting wins at %j',
    size => {
      expect(resolveLayoutMode('code', size)).toBe('code');
      expect(resolveLayoutMode('agent', size)).toBe('agent');
    },
  );

  test('auto keeps the orientation rule: code in landscape, agent in portrait', () => {
    expect(resolveLayoutMode('auto', PHONE_PORTRAIT)).toBe('agent');
    expect(resolveLayoutMode('auto', PHONE_LANDSCAPE)).toBe('code');
    expect(resolveLayoutMode('auto', TABLET_LANDSCAPE)).toBe('code');
    expect(resolveLayoutMode('auto', TABLET_PORTRAIT)).toBe('agent');
  });

  test('auto is code on a portrait screen at least 840dp wide', () => {
    expect(resolveLayoutMode('auto', {width: 900, height: 1300})).toBe('code');
  });

  test('an invalid setting acts as auto', () => {
    for (const setting of ['x', undefined, 3]) {
      expect(resolveLayoutMode(setting, PHONE_LANDSCAPE)).toBe('code');
      expect(resolveLayoutMode(setting, PHONE_PORTRAIT)).toBe('agent');
    }
  });
});
