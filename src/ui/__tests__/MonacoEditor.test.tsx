/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

const injected: string[] = [];
let webProps: {
  onMessage: (e: {nativeEvent: {data: string}}) => void;
  onLayout?: () => void;
} | null = null;

jest.mock('react-native-webview', () => {
  const ReactMock = require('react');
  return {
    WebView: ReactMock.forwardRef((props: typeof webProps, ref: React.Ref<unknown>) => {
      webProps = props;
      ReactMock.useImperativeHandle(ref, () => ({injectJavaScript: (s: string) => injected.push(s)}));
      return null;
    }),
  };
});

jest.mock('react-native/Libraries/Components/Keyboard/Keyboard', () => ({
  __esModule: true,
  default: {addListener: () => ({remove: () => {}})},
}));

import {MonacoEditor, type MonacoHandle} from '../MonacoEditor';

test('a load sent to a freshly mounted editor (after the welcome state) arrives once the page is ready', async () => {
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} saveArmed={false} />);
  });
  ref.current?.load('const a = 1;\n', 'typescript', {uri: 'content://a.ts', dirty: false});
  expect(injected).toHaveLength(0);
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  expect(injected).toHaveLength(1);
  expect(injected[0]).toContain('const a = 1;');
  expect(injected[0]).toContain('content://a.ts');
});

test('each WebView resize (keyboard inset, panel clamp) asks the page to reveal the caret (KTD14)', async () => {
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor saveArmed={false} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  webProps?.onLayout?.();
  expect(injected.some(s => s.includes('revealCaret'))).toBe(true);
});

test('key() sends the additive C-EDITOR key message (U7)', async () => {
  injected.length = 0;
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} saveArmed={false} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  ref.current?.key('ArrowLeft');
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'key', key: 'ArrowLeft'})));
});

test('editor text focus changes from the page reach onFocusChange', async () => {
  const onFocusChange = jest.fn();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor saveArmed={false} onFocusChange={onFocusChange} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'focus', focused: true})}});
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'focus', focused: false})}});
  });
  expect(onFocusChange.mock.calls).toEqual([[true], [false]]);
});
