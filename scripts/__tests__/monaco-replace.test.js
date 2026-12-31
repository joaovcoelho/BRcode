/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

// The editor page's side of a replace: it changes a shown file only while it still holds the checked text.
const {html} = require('../copy-monaco');

const source = html.slice(html.indexOf('  function unixLines'), html.indexOf('  function onContentChange'));

function page(value) {
  const calls = [];
  const model = {getValue: () => value, getFullModelRange: () => 'all'};
  const editor = {pushUndoStop: () => {}, executeEdits: (_who, edits) => calls.push(...edits.map(e => [e.range, e.text]))};
  const groups = [{shown: true, uri: 'a', model, editor}];
  // eslint-disable-next-line no-new-func -- the page's own source, as the build writes it
  const make = new Function('groups', 'flushBuffer', 'markSaved', 'monacoRange', `${source}; return replaceShown;`);
  const replace = make(groups, () => calls.push('flush'), () => calls.push('saved'), r => r);
  return {calls, replace};
}

test('edits go in when the text is the checked one, line endings and byte order mark aside', () => {
  const {calls, replace} = page('a\nb');
  expect(replace([{uri: 'a', from: '\uFEFFa\r\nb', range: 'r', text: 'x'}], true)).toBe(true);
  expect(calls).toEqual([['r', 'x'], 'saved']);
});

test('typed text stays: nothing is applied, and it is sent to the app', () => {
  const {calls, replace} = page('a typed');
  expect(replace([{uri: 'a', from: 'a', range: 'r', text: 'x'}], true)).toBe(false);
  expect(calls).toEqual(['flush']);
});

test('an Undo writes the whole text, and leaves the dot when it was unsaved', () => {
  const {calls, replace} = page('new');
  expect(replace([{uri: 'a', from: 'new', text: 'old', whole: true}], false)).toBe(true);
  expect(calls).toEqual([['all', 'old']]);
  expect(replace([{uri: 'other', from: 'new', text: 'old'}], false)).toBe(true);
});
