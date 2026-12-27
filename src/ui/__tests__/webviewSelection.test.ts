/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {WEBVIEW_SELECTION_JS} from '../webviewSelection';

type El = {tagName: string; isContentEditable?: boolean; parentElement?: El};

function stopped(selection: string, target: El) {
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
  listener!({composedPath: () => [target], stopImmediatePropagation, preventDefault});
  expect(preventDefault).not.toHaveBeenCalled();
  return stopImmediatePropagation.mock.calls.length > 0;
}

test('keeps contextmenu from the page only for a text selection outside an editable field', () => {
  expect(stopped('text', {tagName: 'P'})).toBe(true);
  expect(stopped('', {tagName: 'P'})).toBe(false);
  expect(stopped('text', {tagName: 'TEXTAREA'})).toBe(false);
  expect(stopped('text', {tagName: 'INPUT'})).toBe(false);
  expect(stopped('text', {tagName: 'SPAN', parentElement: {tagName: 'DIV', isContentEditable: true}})).toBe(false);
  expect(WEBVIEW_SELECTION_JS.endsWith(';true;')).toBe(true);
});
