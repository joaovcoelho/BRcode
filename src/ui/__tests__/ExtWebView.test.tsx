/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

const injected: string[] = [];
jest.mock('react-native-webview', () => {
  const ReactMock = require('react');
  return {
    WebView: ReactMock.forwardRef((_props: unknown, ref: React.Ref<unknown>) => {
      ReactMock.useImperativeHandle(ref, () => ({injectJavaScript: (js: string) => injected.push(js)}));
      return null;
    }),
  };
});
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {registerWebview: jest.fn(), unregisterWebview: jest.fn(), showKeyboard: jest.fn()},
}));
jest.mock('../../host/app', () => ({openExternal: jest.fn(async () => undefined)}));
jest.mock('../../host/extHost', () => ({invokeMainThread: jest.fn(async () => null)}));
jest.mock('../../host/extensions', () => ({listExtensions: jest.fn(() => [])}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => null)}));
let mockTheme = 'Dark 2026';
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

import fs from 'fs';
import path from 'path';
import NativeBRCoreApp from '../../../specs/NativeBRCoreApp';
import {openExternal} from '../../host/app';
import {handleWebviewEvent, resetExtWebviews} from '../../host/extWebviews';
import {getKeyboardState, getTarget, show} from '../keyboard/controller';
import {WEBVIEW_FOCUS_JS, parseWebviewFocus} from '../monaco/protocol';
import {WEBVIEW_SELECTION_JS} from '../webviewSelection';
import {ExtHostWebView, WEBVIEW_ORIGIN, WEBVIEW_SHOW_KEYBOARD_JS, fromWebviewOrigin} from '../ExtWebView';
import {themeOf} from '../../host/themes';
import {refreshChrome} from '../shell/useChrome';

const app = NativeBRCoreApp as unknown as {registerWebview: jest.Mock; unregisterWebview: jest.Mock};
const URL = 'http://localhost/h1/index.html';

beforeEach(() => {
  resetExtWebviews();
  jest.clearAllMocks();
  handleWebviewEvent({
    type: 'webviewPanelCreate',
    handle: 'h1',
    viewType: 'x.panel',
    extensionId: 'pub.ext',
    title: 't',
    options: {enableScripts: true},
  });
  handleWebviewEvent({type: 'webviewHtml', handle: 'h1', html: '<p>hi</p>'});
});

test('loads from the fixed https origin and blocks other navigation', async () => {
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<ExtHostWebView handle="h1" />);
  });
  expect(app.registerWebview).toHaveBeenCalledWith('h1', '<p>hi</p>', []);
  const web = root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0];
  expect(web.props.source).toEqual({uri: URL});
  expect(web.props.setSupportMultipleWindows).toBe(false);
  expect(web.props.originWhitelist).toEqual(['*']);
  expect(web.props.scalesPageToFit).toBe(false);
  expect(web.props.onShouldStartLoadWithRequest({url: 'https://example.com/'})).toBe(false);
  expect(web.props.onShouldStartLoadWithRequest({url: URL})).toBe(true);
  await ReactTestRenderer.act(() => {
    root.unmount();
  });
  expect(app.unregisterWebview).toHaveBeenCalledWith('h1');
});

test('the injected theme table, body class and background follow the colour theme, and a running page is updated', async () => {
  const webOf = (root: ReactTestRenderer.ReactTestRenderer) => root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0];
  const mount = async (theme: string) => {
    mockTheme = theme;
    ReactTestRenderer.act(() => refreshChrome());
    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<ExtHostWebView handle="h1" />);
    });
    return root;
  };
  const dark = await mount('Dark 2026');
  expect(webOf(dark).props.injectedJavaScriptBeforeContentLoaded).toContain('vscode-dark');
  expect(webOf(dark).props.injectedJavaScriptBeforeContentLoaded).toContain('--vscode-editor-background:#121314');
  expect(StyleSheet.flatten(webOf(dark).props.style).backgroundColor).toBe('#121314');
  await ReactTestRenderer.act(() => dark.unmount());

  const light = await mount('Light 2026');
  expect(webOf(light).props.injectedJavaScriptBeforeContentLoaded).toContain('vscode-light');
  expect(webOf(light).props.injectedJavaScriptBeforeContentLoaded).toContain('--vscode-editor-background:#ffffff');
  expect(StyleSheet.flatten(webOf(light).props.style).backgroundColor).toBe('#ffffff');

  injected.length = 0;
  await ReactTestRenderer.act(() => webOf(light).props.onLoadEnd());
  mockTheme = 'Dark 2026';
  await ReactTestRenderer.act(() => refreshChrome());
  expect(injected.at(-1)).toContain('vscode-dark');
  expect(injected.at(-1)).toContain('--vscode-editor-background:#121314');
  await ReactTestRenderer.act(() => light.unmount());
});

test('US1-AC2: a page is given every colour of the theme, its class and its name', async () => {
  mockTheme = 'Dark 2026';
  ReactTestRenderer.act(() => refreshChrome());
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<ExtHostWebView handle="h1" />);
  });
  const script: string = root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0].props.injectedJavaScriptBeforeContentLoaded;
  const missing = Object.entries(themeOf('Dark 2026').colors).filter(([id, color]) => !script.includes(`--vscode-${id.replace(/\./g, '-')}:${color}`));
  expect(missing).toEqual([]);
  expect(script).toContain('--vscode-sideBar-background:#191a1b');
  expect(script).toContain('b.dataset.vscodeThemeKind="vscode-dark";b.dataset.vscodeThemeName="Dark 2026"');
});

test('a clicked web link opens in the phone browser; a subframe and other schemes are left alone', async () => {
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<ExtHostWebView handle="h1" />);
  });
  const nav = root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0].props.onShouldStartLoadWithRequest;
  expect(nav({url: 'https://github.com/login/device?code=1', isTopFrame: true})).toBe(false);
  expect(nav({url: 'http://example.com/'})).toBe(false);
  expect(openExternal).toHaveBeenCalledTimes(2);
  expect(openExternal).toHaveBeenCalledWith('https://github.com/login/device?code=1');
  (openExternal as jest.Mock).mockClear();
  // A subframe such as an extension's http://127.0.0.1:<port> frame loads in place.
  expect(nav({url: 'http://127.0.0.1:4000/', isTopFrame: false})).toBe(true);
  for (const blocked of ['intent://x#Intent;end', 'tel:112', 'file:///etc/passwd', 'javascript:alert(1)']) {
    expect(nav({url: blocked, isTopFrame: true})).toBe(false);
  }
  expect(openExternal).not.toHaveBeenCalled();
  await ReactTestRenderer.act(() => {
    root.unmount();
  });
});

test('a host message reaches the page through a real postMessage to its own origin (trusted, like a VS Code webview)', async () => {
  injected.length = 0;
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<ExtHostWebView handle="h1" />);
  });
  const web = root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0];
  await ReactTestRenderer.act(() => {
    web.props.onLoadEnd();
    handleWebviewEvent({type: 'webviewMessage', handle: 'h1', message: '{"type":"init"}'});
  });
  const posted: {data: unknown; targetOrigin: string}[] = [];
  const page = {postMessage: (data: unknown, targetOrigin: string) => posted.push({data, targetOrigin})};
  const location = {origin: 'http://localhost'};
  for (const js of injected) {
    require('vm').runInNewContext(js, {window: page, location, JSON});
  }
  // A synthetic MessageEvent is never isTrusted; Kilo Code drops untrusted messages.
  expect(injected.join('')).not.toContain('new MessageEvent');
  expect(posted).toEqual([{data: {type: 'init'}, targetOrigin: 'http://localhost'}]);
  await ReactTestRenderer.act(() => {
    root.unmount();
  });
});

test('only a focus with no pointerdown on the field is suppressed; a click restores it and asks for the keyboard', () => {
  const posted: string[] = [];
  const on: Record<string, (e: object) => void> = {};
  require('vm').runInNewContext(WEBVIEW_FOCUS_JS, {
    window: {ReactNativeWebView: {postMessage: (m: string) => posted.push(m)}},
    document: {addEventListener: (type: string, fn: (e: object) => void) => (on[type] = fn)},
  });
  // A direct tap keeps the browser's keyboard, and posts no tap message.
  const tapped = {tagName: 'TEXTAREA', inputMode: ''};
  on.pointerdown({target: tapped});
  on.focusin({target: tapped});
  on.click({target: tapped});
  expect(tapped.inputMode).toBe('');
  expect(posted.map(parseWebviewFocus)).toEqual([true]);
  // A pointerdown on another field does not count.
  posted.length = 0;
  const field = {tagName: 'INPUT', inputMode: 'email'};
  on.focusin({target: field});
  expect(field.inputMode).toBe('none');
  // A scroll that starts on the field posts nothing.
  on.pointerdown({target: field});
  expect(field.inputMode).toBe('none');
  expect(posted.map(parseWebviewFocus)).toEqual([true]);
  on.click({target: field});
  expect(field.inputMode).toBe('email');
  expect(posted.map(parseWebviewFocus)).toEqual([true, 'tap']);
});

test('the script is injected, and its tap message shows the keyboard without reaching the extension', async () => {
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<ExtHostWebView handle="h1" />);
  });
  const web = root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0];
  expect(web.props.injectedJavaScriptBeforeContentLoaded).toContain(WEBVIEW_FOCUS_JS);
  expect(web.props.injectedJavaScriptBeforeContentLoaded).toContain(WEBVIEW_SELECTION_JS);
  expect(web.props.injectedJavaScriptBeforeContentLoadedForMainFrameOnly).toBe(false);
  expect(WEBVIEW_FOCUS_JS).toContain("'focusin'");
  expect(WEBVIEW_FOCUS_JS).toContain("'click'");
  web.props.onMessage({nativeEvent: {data: '{"brcodeKeyboardTap":true}', url: URL}});
  expect(getKeyboardState().surface).toBe('webview');
  expect((NativeBRCoreApp as unknown as {showKeyboard: jest.Mock}).showKeyboard).toHaveBeenCalledTimes(1);
  await ReactTestRenderer.act(() => root.unmount());
});

test('accepts a message from the view origin (bare origin or handle path) and drops others', () => {
  // WebMessageListener reports only the bare origin; the old path-prefix check dropped every message.
  expect(fromWebviewOrigin('http://localhost', 'h1')).toBe(true);
  expect(fromWebviewOrigin(URL, 'h1')).toBe(true);
  expect(fromWebviewOrigin(null, 'h1')).toBe(true);
  expect(fromWebviewOrigin('https://evil.example.com/', 'h1')).toBe(false);
});

test('the origin equals the constant the Android document-start script is bound to', () => {
  const kotlin = fs.readFileSync(
    path.join(__dirname, '../../../android/app/src/main/java/com/brcode/app/BrcodeWebViewManager.kt'),
    'utf8',
  );
  expect(/const val WEBVIEW_ORIGIN = "([^"]+)"/.exec(kotlin)?.[1]).toBe(WEBVIEW_ORIGIN);
});

test('the focused webview receives bar keys and the keyboard request, and unmounting drops it', async () => {
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<ExtHostWebView handle="h1" />);
  });
  const web = root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0];
  await ReactTestRenderer.act(() => web.props.onMessage({nativeEvent: {data: '{"brcodeKeyboardFocus":true}', url: URL}}));
  expect(getKeyboardState().surface).toBe('webview');
  injected.length = 0;
  getTarget()!({key: 'ArrowUp', mods: []});
  expect(injected.join('')).toContain('"key":"ArrowUp"');
  injected.length = 0;
  show();
  expect(injected).toEqual([WEBVIEW_SHOW_KEYBOARD_JS]);
  await ReactTestRenderer.act(() => root.unmount());
  await new Promise(resolve => setTimeout(resolve, 210));
  expect(getKeyboardState().surface).toBe('none');
  expect(getTarget()).toBeUndefined();
});

test('the keyboard request restores a suppressed field without reporting a blur', () => {
  const calls: string[] = [];
  const field = {
    inputMode: 'none',
    brcodeInputMode: 'email' as string | undefined,
    brcodeDown: 0,
    blur: () => calls.push('blur'),
    focus: () => calls.push('focus'),
  };
  const window = {
    addEventListener: (type: string) => calls.push(`stop ${type}`),
    removeEventListener: (type: string) => calls.push(`resume ${type}`),
  };
  require('vm').runInNewContext(WEBVIEW_SHOW_KEYBOARD_JS, {window, document: {activeElement: field}});
  expect(field.inputMode).toBe('email');
  expect(field.brcodeInputMode).toBeUndefined();
  expect(field.brcodeDown).toBeGreaterThan(0);
  expect(calls).toEqual(['stop focusout', 'blur', 'resume focusout', 'focus']);
});

test('a page whose state is kept finds it again, and its extension does not get it as a message', async () => {
  const {invokeMainThread} = require('../../host/extHost') as {invokeMainThread: jest.Mock};
  const mount = async () => {
    let root!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      root = ReactTestRenderer.create(<ExtHostWebView handle="h1" stateKey="0 doc.pdf" />);
    });
    return {root, web: root.root.findAll(n => n.props.testID === 'ext-webview-h1')[0]};
  };
  const first = await mount();
  expect(first.web.props.injectedJavaScriptBeforeContentLoaded).toContain('window.brcodeKeptState={};');
  invokeMainThread.mockClear();
  ReactTestRenderer.act(() => first.web.props.onMessage({nativeEvent: {data: '{"brcodeState":{"location":"page=3"}}', url: WEBVIEW_ORIGIN}}));
  expect(invokeMainThread).not.toHaveBeenCalled();
  await ReactTestRenderer.act(() => first.root.unmount());
  const again = await mount();
  expect(again.web.props.injectedJavaScriptBeforeContentLoaded).toContain('window.brcodeKeptState={"v":{"location":"page=3"}};');
  await ReactTestRenderer.act(() => again.root.unmount());
});
