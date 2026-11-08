/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('react-native-webview', () => {
  const ReactMock = require('react');
  return {
    WebView: ReactMock.forwardRef((_props: unknown, ref: React.Ref<unknown>) => {
      ReactMock.useImperativeHandle(ref, () => ({injectJavaScript: () => {}}));
      return null;
    }),
  };
});
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {registerWebview: jest.fn(), unregisterWebview: jest.fn()},
}));
jest.mock('../../host/extHost', () => ({
  RESTART_EXT_HOST_COMMAND_ID: 'workbench.action.restartExtensionHost',
  invokeMainThread: jest.fn(async () => null),
  isWorkspaceTrusted: jest.fn(() => true),
  setWorkspaceTrust: jest.fn(async () => ({})),
}));
jest.mock('../../host/extensions', () => ({
  contributedViews: jest.fn(() => []),
  listExtensions: jest.fn(() => [{id: 'pub.man', name: 'Man Ext'}]),
  subscribeExtensions: jest.fn(() => () => {}),
}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => null)}));
jest.mock('../../host/commands', () => ({executeCommand: jest.fn(async () => undefined)}));

import {getExtWebview, handleWebviewEvent, resetExtWebviews} from '../../host/extWebviews';
import {RestartExtHostAction, WebviewViewsPane} from '../WebviewViewsPane';

const {invokeMainThread, isWorkspaceTrusted, setWorkspaceTrust} = jest.requireMock('../../host/extHost');
const {executeCommand} = jest.requireMock('../../host/commands');
const {contributedViews} = jest.requireMock('../../host/extensions');
const {getPublishedIdentity} = jest.requireMock('../../core/workspace');
const PROVIDER = {type: 'webviewViewProvider', viewType: 'x.view', extensionId: 'pub.ext'};

let root: ReactTestRenderer.ReactTestRenderer;

async function render() {
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<WebviewViewsPane />);
  });
}

function find(testID: string) {
  return root.root.findAll(n => n.props.testID === testID);
}

beforeEach(() => {
  resetExtWebviews();
  jest.clearAllMocks();
  contributedViews.mockReturnValue([]);
  isWorkspaceTrusted.mockReturnValue(true);
  getPublishedIdentity.mockReturnValue(null);
});

test('shows the empty text with no providers', async () => {
  await render();
  expect(find('webview-empty').length).toBeGreaterThan(0);
});

test('lists a provider sent by the sidecar', async () => {
  await render();
  await ReactTestRenderer.act(() => {
    handleWebviewEvent(PROVIDER);
  });
  expect(find('webview-provider-x.view').length).toBeGreaterThan(0);
  expect(find('webview-empty')).toHaveLength(0);
});

test('pressing a provider resolves it and shows the webview, Back disposes it', async () => {
  await render();
  await ReactTestRenderer.act(() => {
    handleWebviewEvent(PROVIDER);
  });
  await ReactTestRenderer.act(async () => {
    find('webview-provider-x.view')[0].props.onPress();
  });
  expect(invokeMainThread).toHaveBeenCalledWith('resolveWebviewView', {viewType: 'x.view', handle: 'view-1'});
  await ReactTestRenderer.act(() => {
    handleWebviewEvent({type: 'webviewHtml', handle: 'view-1', html: '<p>hi</p>'});
  });
  expect(find('ext-webview-view-1').length).toBeGreaterThan(0);
  await ReactTestRenderer.act(() => {
    find('webview-back')[0].props.onPress();
  });
  expect(find('webview-provider-x.view').length).toBeGreaterThan(0);
  expect(getExtWebview('view-1')).toBeUndefined();
});

test('a failed resolve shows the error', async () => {
  invokeMainThread.mockRejectedValueOnce(new Error('boom'));
  await render();
  await ReactTestRenderer.act(() => {
    handleWebviewEvent(PROVIDER);
  });
  await ReactTestRenderer.act(async () => {
    find('webview-provider-x.view')[0].props.onPress();
  });
  expect(find('webview-error')[0].props.children).toBe('boom');
});

test('a resolve with no answer shows the error', async () => {
  invokeMainThread.mockResolvedValueOnce(undefined);
  await render();
  await ReactTestRenderer.act(() => {
    handleWebviewEvent(PROVIDER);
  });
  await ReactTestRenderer.act(async () => {
    find('webview-provider-x.view')[0].props.onPress();
  });
  expect(find('webview-error')[0].props.children).toBe('the view did not open: the extension host did not answer');
});

test("lists a webview view from an installed extension's manifest before it activates", async () => {
  contributedViews.mockReturnValue([
    {id: 'm.view', name: 'Manifest View', type: 'webview', extensionId: 'pub.man'},
    {id: 'm.tree', name: 'Tree View', type: 'tree', extensionId: 'pub.man'},
  ]);
  await render();
  expect(find('webview-provider-m.view').length).toBeGreaterThan(0);
  expect(find('webview-provider-m.tree')).toHaveLength(0);
  expect(JSON.stringify(root.toJSON())).toContain('Manifest View');
  expect(JSON.stringify(root.toJSON())).toContain('pub.man · m.view');
});

test('a manifest view and a runtime provider with the same id show once', async () => {
  contributedViews.mockReturnValue([{id: 'x.view', name: 'Pretty Title', type: 'webview', extensionId: 'pub.ext'}]);
  await render();
  await ReactTestRenderer.act(() => {
    handleWebviewEvent(PROVIDER);
  });
  expect(root.root.findAll(n => n.props.testID === 'webview-provider-x.view' && typeof n.type === 'string')).toHaveLength(1);
  expect(JSON.stringify(root.toJSON())).toContain('Pretty Title');
});

test('a restricted folder shows the trust note, and Trust this folder calls setWorkspaceTrust(true)', async () => {
  getPublishedIdentity.mockReturnValue({posixRoot: 'file:///data/ws'});
  isWorkspaceTrusted.mockReturnValue(false);
  await render();
  expect(JSON.stringify(root.toJSON())).toContain('This folder is in restricted mode');
  await ReactTestRenderer.act(async () => {
    find('webview-trust')[0].props.onPress();
  });
  expect(setWorkspaceTrust).toHaveBeenCalledWith(true);
  expect(find('webview-trust')).toHaveLength(0);
});

test('Restart Extension Host runs workbench.action.restartExtensionHost', async () => {
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<RestartExtHostAction />);
  });
  const btn = root.root.find(n => n.props.accessibilityLabel === 'Restart Extension Host' && n.props.onPress);
  expect(btn.props.disabled).toBe(false);
  await ReactTestRenderer.act(async () => {
    btn.props.onPress();
  });
  expect(executeCommand).toHaveBeenCalledWith('workbench.action.restartExtensionHost');
});

test('Restart Extension Host is disabled until the restart finishes', async () => {
  let finish = () => {};
  executeCommand.mockReturnValueOnce(new Promise<void>(resolve => (finish = resolve)));
  await ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<RestartExtHostAction />);
  });
  await ReactTestRenderer.act(async () => {
    find('restart-ext-host')[0].props.onPress();
  });
  expect(find('restart-ext-host')[0].props.disabled).toBe(true);
  await ReactTestRenderer.act(async () => {
    finish();
  });
  expect(find('restart-ext-host')[0].props.disabled).toBe(false);
});

test('an open view whose webview is gone after a restart goes back to the list', async () => {
  await render();
  await ReactTestRenderer.act(() => {
    handleWebviewEvent(PROVIDER);
  });
  await ReactTestRenderer.act(async () => {
    find('webview-provider-x.view')[0].props.onPress();
  });
  await ReactTestRenderer.act(() => {
    handleWebviewEvent({type: 'webviewHtml', handle: 'view-1', html: '<p>hi</p>'});
  });
  expect(find('ext-webview-view-1').length).toBeGreaterThan(0);
  await ReactTestRenderer.act(() => {
    resetExtWebviews();
  });
  expect(find('ext-webview-view-1')).toHaveLength(0);
  expect(find('webview-empty').length).toBeGreaterThan(0);
});

test('the open view shows the extension name and the view name above the webview', async () => {
  contributedViews.mockReturnValue([{id: 'm.view', name: 'Manifest View', type: 'webview', extensionId: 'pub.man'}]);
  await render();
  await ReactTestRenderer.act(async () => {
    find('webview-provider-m.view')[0].props.onPress();
  });
  const text = find('webview-owner')[0]
    .findAll(n => typeof n.props.children === 'string')
    .map(n => n.props.children)
    .join('|');
  expect(text).toContain('Man Ext');
  expect(text).toContain('Manifest View');
  expect(find('webview-back')[0].props.accessibilityLabel).toBe('Back to extension views');
});
