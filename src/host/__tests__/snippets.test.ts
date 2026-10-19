/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {parseSnippetFile} from '../snippets';

test('maps prefix and body to CompletionDTO', () => {
  const json = JSON.stringify({
    'Print to console': {prefix: 'log', body: 'console.log($1);'},
  });
  expect(parseSnippetFile(json)).toEqual([
    {label: 'log', insertText: 'console.log($1);', kind: 'snippet', snippet: true},
  ]);
});

test('joins array body with newline', () => {
  const json = JSON.stringify({
    block: {prefix: 'fn', body: ['function $1() {', '  $0', '}']},
  });
  expect(parseSnippetFile(json)).toEqual([
    {label: 'fn', insertText: 'function $1() {\n  $0\n}', kind: 'snippet', snippet: true},
  ]);
});

test('array prefix yields one completion per prefix', () => {
  const json = JSON.stringify({
    log: {prefix: ['log', 'clog'], body: 'console.log($1);'},
  });
  expect(parseSnippetFile(json)).toEqual([
    {label: 'log', insertText: 'console.log($1);', kind: 'snippet', snippet: true},
    {label: 'clog', insertText: 'console.log($1);', kind: 'snippet', snippet: true},
  ]);
});

test('invalid JSON fails closed to empty list', () => {
  expect(parseSnippetFile('{not json')).toEqual([]);
  expect(parseSnippetFile('[]')).toEqual([]);
});
