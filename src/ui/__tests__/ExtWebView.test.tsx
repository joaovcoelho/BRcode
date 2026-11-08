/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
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
  default: {registerWebview: jest.fn(), unregisterWebview: jest.fn()},
}));
jest.mock('../../host/extHost', () => ({invokeMainThread: jest.fn(async () => null)}));
jest.mock('../../host/extensions', () => ({listExtensions: jest.fn(() => [])}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => null)}));

import fs from 'fs';
import path from 'path';
import NativeBRCoreApp from '../../../specs/NativeBRCoreApp';
import {handleWebviewEvent, resetExtWebviews} from '../../host/extWebviews';
import {ExtHostWebView, WEBVIEW_ORIGIN, fromWebviewOrigin} from '../ExtWebView';

const app = NativeBRCoreApp as unknown as {registerWebview: jest.Mock; unregisterWebview: jest.Mock};
const URL = 'https://vscode-webview.vscode-cdn.net/h1/index.html';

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
  expect(web.props.onShouldStartLoadWithRequest({url: 'https://example.com/'})).toBe(false);
  expect(web.props.onShouldStartLoadWithRequest({url: URL})).toBe(true);
  await ReactTestRenderer.act(() => {
    root.unmount();
  });
  expect(app.unregisterWebview).toHaveBeenCalledWith('h1');
});

test('a host message reaches the page as a same-origin MessageEvent, like a VS Code webview', async () => {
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
  const events: {type: string; init: {data: unknown; origin?: string; source?: unknown}}[] = [];
  const page = {
    dispatchEvent: (e: (typeof events)[number]) => events.push(e),
    parent: undefined as unknown,
  };
  page.parent = page;
  class FakeMessageEvent {
    constructor(
      public type: string,
      public init: {data: unknown; origin?: string; source?: unknown},
    ) {}
  }
  const location = {origin: 'https://vscode-webview.vscode-cdn.net'};
  for (const js of injected) {
    require('vm').runInNewContext(js, {window: page, location, MessageEvent: FakeMessageEvent, JSON});
  }
  expect(events).toHaveLength(1);
  expect(events[0].init).toEqual({data: {type: 'init'}, origin: 'https://vscode-webview.vscode-cdn.net', source: page});
  await ReactTestRenderer.act(() => {
    root.unmount();
  });
});

test('accepts a message from the view origin (bare origin or handle path) and drops others', () => {
  // WebMessageListener reports only the bare origin; the old path-prefix check dropped every message.
  expect(fromWebviewOrigin('https://vscode-webview.vscode-cdn.net', 'h1')).toBe(true);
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
