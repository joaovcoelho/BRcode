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

let mockTheme: string | undefined;
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

import {MonacoEditor, type MonacoHandle} from '../MonacoEditor';
import {refreshChrome} from '../shell/useChrome';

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
  expect(injected).toHaveLength(2);
  expect(injected[0]).toContain(JSON.stringify(JSON.stringify({type: 'theme', theme: 'vs-dark'})));
  expect(injected[1]).toContain('const a = 1;');
  expect(injected[1]).toContain('content://a.ts');
});

test('the page gets the resolved theme on mount and whenever it changes', async () => {
  const themeMessages = () => injected.filter(s => s.includes('theme'));
  mockTheme = 'Default Light Modern';
  ReactTestRenderer.act(() => refreshChrome());
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor saveArmed={false} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  expect(themeMessages().at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'theme', theme: 'vs'})));
  mockTheme = 'Default Dark Modern';
  await ReactTestRenderer.act(() => refreshChrome());
  expect(themeMessages().at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'theme', theme: 'vs-dark'})));
  mockTheme = undefined;
  ReactTestRenderer.act(() => refreshChrome());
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

test('a page feature request is answered with the host result, and provider changes reach the page', async () => {
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor saveArmed={false} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  injected.length = 0;
  const {setProviders} = require('../../host/languageFeatures') as typeof import('../../host/languageFeatures');
  const items = [{handle: 1, kind: 'rename' as const, languages: ['*']}];
  await ReactTestRenderer.act(() => {
    setProviders(items);
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'providers', items})));
  await ReactTestRenderer.act(async () => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'feature', requestId: 9, name: 'provideRenameEdits', args: {handle: 1}})}});
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'featureResult', requestId: 9, result: null})));
});

test('decoration changes reach the page, and a page that becomes ready gets the current set', async () => {
  injected.length = 0;
  const {setDecorations} = require('../../host/languageFeatures') as typeof import('../../host/languageFeatures');
  const items = [{key: 'k', options: {}, ranges: [{range: {startLine: 1, startColumn: 1, endLine: 1, endColumn: 2}}]}];
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor saveArmed={false} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  await ReactTestRenderer.act(() => {
    setDecorations(items);
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'decorations', items})));
  injected.length = 0;
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor saveArmed={false} />);
  });
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'decorations', items})));
  await ReactTestRenderer.act(() => {
    setDecorations([]);
  });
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

const ready = () =>
  ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'ready'})}});
  });

test('onReady fires once per ready transition, not on every re-render (#26)', async () => {
  const calls: number[] = [];
  let root: ReactTestRenderer.ReactTestRenderer | undefined;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<MonacoEditor saveArmed={false} onReady={() => calls.push(1)} />);
  });
  await ready();
  for (let i = 0; i < 3; i++) {
    await ReactTestRenderer.act(() => {
      root?.update(<MonacoEditor saveArmed={false} onReady={() => calls.push(1)} />);
    });
  }
  expect(calls).toHaveLength(1);
});

test('the save reply carries uri + versionId to onText and saved() echoes them (#1)', async () => {
  const onText = jest.fn();
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} saveArmed onText={onText} />);
  });
  await ready();
  webProps?.onMessage({
    nativeEvent: {data: JSON.stringify({type: 'text', text: 'x', uri: 'content://a', versionId: 9})},
  });
  expect(onText).toHaveBeenCalledWith('x', {uri: 'content://a', versionId: 9});
  ref.current?.saved(onText.mock.calls[0][1]);
  expect(injected.at(-1)).toContain(
    JSON.stringify(JSON.stringify({type: 'saveResult', ok: true, uri: 'content://a', versionId: 9})),
  );
});

test('bufferUri() tells the page the buffer was renamed so streaming continues (#25)', async () => {
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} saveArmed={false} />);
  });
  await ready();
  ref.current?.bufferUri('content://b.ts');
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'bufferUri', uri: 'content://b.ts'})));
});

test('codeActions() asks the page and resolves with the items of the matching reply', async () => {
  injected.length = 0;
  const ref = React.createRef<MonacoHandle>();
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<MonacoEditor ref={ref} saveArmed={false} />);
  });
  await ready();
  const asked = ref.current?.codeActions('refactor');
  expect(injected.at(-1)).toContain(JSON.stringify(JSON.stringify({type: 'codeActions', only: 'refactor', requestId: 1})));
  const item = {title: 'Extract', handle: 1, cacheId: 2, index: 0};
  await ReactTestRenderer.act(() => {
    webProps?.onMessage({nativeEvent: {data: JSON.stringify({type: 'codeActions', requestId: 1, items: [item]})}});
  });
  await expect(asked).resolves.toEqual([item]);
});
