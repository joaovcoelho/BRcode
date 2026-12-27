/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {WEBVIEW_SELECTION_JS} from '../webviewSelection';

type El = {tagName: string; isContentEditable?: boolean; parentElement?: El};

function cancelBlocked(selection: string, target: El) {
  let listener: ((e: object) => void) | undefined;
  let capture: boolean | undefined;
  require('vm').runInNewContext(WEBVIEW_SELECTION_JS, {
    window: {
      getSelection: () => ({toString: () => selection}),
      addEventListener: (type: string, fn: (e: object) => void, useCapture: boolean) => {
        expect(type).toBe('contextmenu');
        listener = fn;
        capture = useCapture;
      },
    },
  });
  expect(capture).toBe(true);
  const stopImmediatePropagation = jest.fn();
  const preventDefault = jest.fn();
  const event: {[key: string]: unknown} = {composedPath: () => [target], stopImmediatePropagation, preventDefault};
  listener!(event);
  // The page's handler runs next and tries to cancel the event.
  (event.preventDefault as () => void)();
  expect(stopImmediatePropagation).not.toHaveBeenCalled();
  return preventDefault.mock.calls.length === 0;
}

test('a page cannot cancel contextmenu for a text selection outside a field, and its handlers still run', () => {
  expect(cancelBlocked('text', {tagName: 'P'})).toBe(true);
  expect(cancelBlocked('', {tagName: 'P'})).toBe(false);
  expect(cancelBlocked('text', {tagName: 'TEXTAREA'})).toBe(false);
  expect(cancelBlocked('text', {tagName: 'INPUT'})).toBe(false);
  expect(cancelBlocked('text', {tagName: 'SPAN', parentElement: {tagName: 'DIV', isContentEditable: true}})).toBe(false);
  expect(WEBVIEW_SELECTION_JS.endsWith(';true;')).toBe(true);
});
