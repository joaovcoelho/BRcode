/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {MAX_SEARCH_HITS, searchInText, takeHits} from '../searchHits';

describe('searchHits', () => {
  const file = {uri: 'content://tree/a.txt', name: 'a.txt'};

  test('query foo in a newline foo bar yields line 2', () => {
    const hits = searchInText('a\nfoo bar\n', 'foo', file);
    expect(hits).toEqual([
      {uri: file.uri, name: 'a.txt', line: 2, preview: 'foo bar'},
    ]);
  });

  test('empty query yields no hits', () => {
    expect(searchInText('foo\nbar', '  ', file)).toEqual([]);
  });

  test('match is case-insensitive', () => {
    expect(searchInText('FooBar', 'foo', file)[0].line).toBe(1);
  });

  test('case-sensitive and invalid regex fail closed', () => {
    expect(searchInText('FooBar', 'foo', file, {isCaseSensitive: true})).toEqual([]);
    expect(searchInText('ab', '(', file, {isRegex: true})).toEqual([]);
    expect(searchInText('ab', 'a.', file, {isRegex: true})[0]?.line).toBe(1);
  });

  test('hit cap keeps 200 of 201 matches', () => {
    const body = Array.from({length: 201}, () => 'foo').join('\n');
    const hits = takeHits([], searchInText(body, 'foo', file));
    expect(hits.length).toBe(MAX_SEARCH_HITS);
  });
});
