/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {monacoOptionsFor, wordWrapSetting, wrapStateFor} from '../monacoOptions';

const unset = () => null;

describe('toolbar wrap state follows editor.wordWrap', () => {
  test('unset or empty reads as no setting and wraps by default', () => {
    expect(wordWrapSetting(unset)).toBeUndefined();
    expect(wordWrapSetting(() => '')).toBeUndefined();
    expect(wrapStateFor(undefined)).toBe(true);
  });

  test('off turns it off, every other value wraps', () => {
    expect(wordWrapSetting(() => 'off')).toBe('off');
    expect(wrapStateFor('off')).toBe(false);
    for (const value of ['on', 'wordWrapColumn', 'bounded']) {
      expect(wrapStateFor(value)).toBe(true);
    }
  });
});

describe('monacoOptionsFor', () => {
  test('agent mode: no minimap, narrow gutter, glyph margin kept for breakpoints, no scroll past the end', () => {
    expect(monacoOptionsFor('agent', unset)).toEqual({
      minimap: {enabled: false},
      lineNumbersMinChars: 3,
      glyphMargin: true,
      folding: true,
      scrollBeyondLastLine: false,
      lineDecorationsWidth: 4,
    });
  });

  test('code mode: the wide gutter with a glyph margin', () => {
    expect(monacoOptionsFor('code', unset)).toEqual({
      minimap: {enabled: false},
      lineNumbersMinChars: 5,
      glyphMargin: true,
      folding: true,
      scrollBeyondLastLine: true,
      lineDecorationsWidth: 10,
    });
  });

  test('a user setting wins over the mode default in both modes', () => {
    const user = (key: string) =>
      ({'editor.minimap.enabled': true, 'editor.glyphMargin': false, 'editor.folding': false})[key];
    for (const mode of ['agent', 'code'] as const) {
      expect(monacoOptionsFor(mode, user)).toMatchObject({
        minimap: {enabled: true},
        glyphMargin: false,
        folding: false,
      });
    }
  });

  test('a setting of the wrong type is ignored', () => {
    const user = (key: string) => (key === 'editor.glyphMargin' ? 'yes' : null);
    expect(monacoOptionsFor('agent', user)).toMatchObject({glyphMargin: true});
  });
});

test('font, wrap, line number and tab size settings pass through; wrong types and empty strings do not', () => {
  const user = (key: string) =>
    ({
      'editor.fontFamily': 'Fira Code',
      'editor.wordWrap': 'bounded',
      'editor.lineNumbers': 'relative',
      'editor.tabSize': 2,
    })[key];
  expect(monacoOptionsFor('code', user)).toMatchObject({
    fontFamily: 'Fira Code',
    wordWrap: 'bounded',
    lineNumbers: 'relative',
    tabSize: 2,
  });
  const bad = (key: string) => ({'editor.fontFamily': '', 'editor.tabSize': '4'})[key];
  const options = monacoOptionsFor('code', bad);
  expect(options).not.toHaveProperty('fontFamily');
  expect(options).not.toHaveProperty('tabSize');
});

