/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {DEFAULT_LAYOUT, MORE_GROUPS, PAGE_KEY_LIMIT, validateLayout} from '../keyboard/layout';

const withPages = (pages: unknown) => ({...DEFAULT_LAYOUT, pages});

describe('keyboard layout', () => {
  test('the default layout passes validation', () => {
    expect(validateLayout(DEFAULT_LAYOUT)).toEqual({layout: DEFAULT_LAYOUT});
    expect(validateLayout(JSON.parse(JSON.stringify(DEFAULT_LAYOUT))).error).toBeUndefined();
  });

  test('the default rows, pages and More groups follow R6 and R9', () => {
    expect(DEFAULT_LAYOUT.row.map(k => k.id)).toEqual([
      'keyboard',
      'escape',
      'tab',
      'ctrl',
      'alt',
      'more',
    ]);
    expect(DEFAULT_LAYOUT.pages[0].map(k => k.label)).toEqual(['←', '↓', '↑', '→', 'Shift']);
    expect(DEFAULT_LAYOUT.pages.every(p => p.length <= PAGE_KEY_LIMIT)).toBe(true);
    const symbols = DEFAULT_LAYOUT.pages.slice(1).flat().map(k => k.value);
    expect(symbols).toEqual(expect.arrayContaining([...'{}()[]<>;:"\'=/\\|&_-~']));
    expect(MORE_GROUPS.map(g => g.keys.length)).toEqual([12, 6, 10, 7]);
  });

  test('an unset setting is the default without an error', () => {
    expect(validateLayout(undefined)).toEqual({layout: DEFAULT_LAYOUT});
    expect(validateLayout(null)).toEqual({layout: DEFAULT_LAYOUT});
  });

  test('an unknown kind returns the default and an error naming the key', () => {
    const got = validateLayout(withPages([[{id: 'boom', label: 'B', kind: 'macro', value: 'x'}]]));
    expect(got.layout).toBe(DEFAULT_LAYOUT);
    expect(got.error).toContain('"boom"');
    expect(got.error).toContain('"macro"');
  });

  test('a page with 6 keys returns the default and an error', () => {
    const six = [...DEFAULT_LAYOUT.pages[0], DEFAULT_LAYOUT.pages[1][0]];
    const got = validateLayout(withPages([six]));
    expect(got.layout).toBe(DEFAULT_LAYOUT);
    expect(got.error).toContain('Page 1');
  });

  test('a layout with no pages returns the default', () => {
    for (const pages of [undefined, []]) {
      const got = validateLayout(withPages(pages));
      expect(got.layout).toBe(DEFAULT_LAYOUT);
      expect(got.error).toBeDefined();
    }
  });

  test('a snippet keeps its text', () => {
    const snippet = {id: 's1', label: 'log', kind: 'snippet', value: 'console.log();\n'};
    const got = validateLayout({...DEFAULT_LAYOUT, snippets: [snippet]});
    expect(got.error).toBeUndefined();
    expect(got.layout.snippets).toEqual([snippet]);
  });

  test('broken input returns the default and an error without throwing', () => {
    const bad = [
      'x',
      [],
      {},
      withPages([[]]),
      withPages(['ab']),
      withPages([new Array(2)]),
      withPages([[null]]),
      withPages([[{id: 'm', label: 'M', kind: 'modifier', value: 'meta'}]]),
      withPages([[{id: 't', label: 'T', kind: 'text'}]]),
      {...DEFAULT_LAYOUT, nav: DEFAULT_LAYOUT.row[1]},
      {...DEFAULT_LAYOUT, snippets: [DEFAULT_LAYOUT.row[1]]},
    ];
    for (const value of bad) {
      const got = validateLayout(value);
      expect(got.layout).toBe(DEFAULT_LAYOUT);
      expect(got.error).toBeTruthy();
    }
  });

  test('a layout without `more` is valid and gets the default More groups', () => {
    const old = {...DEFAULT_LAYOUT, more: undefined};
    const got = validateLayout(old);
    expect(got.error).toBeUndefined();
    expect(got.layout.more).toEqual(MORE_GROUPS);
  });

  test('a custom `more` is kept', () => {
    const more = [{title: 'Mine', keys: [DEFAULT_LAYOUT.row[1]]}];
    expect(validateLayout({...DEFAULT_LAYOUT, more}).layout.more).toEqual(more);
  });

  test('a broken `more` returns the default and an error', () => {
    const barKey = DEFAULT_LAYOUT.row[0];
    for (const more of ['x', [null], [{keys: []}], [{title: 'A'}], [{title: 'A', keys: [barKey]}]]) {
      const got = validateLayout({...DEFAULT_LAYOUT, more});
      expect(got.layout).toBe(DEFAULT_LAYOUT);
      expect(got.error).toBeTruthy();
    }
  });

  test('the row needs exactly one More key', () => {
    const more = DEFAULT_LAYOUT.row[5];
    for (const row of [DEFAULT_LAYOUT.row.slice(0, 5), [...DEFAULT_LAYOUT.row, {...more, id: 'more2'}]]) {
      expect(validateLayout({...DEFAULT_LAYOUT, row}).error).toBe('Row 1 needs the More key');
    }
  });
});

test('a list with the same key id twice is invalid', () => {
  const esc = {id: 'escape', label: 'Esc', kind: 'key', value: 'Escape'};
  const {error} = validateLayout({...DEFAULT_LAYOUT, row: [...DEFAULT_LAYOUT.row, esc]});
  expect(error).toBe('Row 1 has the key "escape" twice');
});
