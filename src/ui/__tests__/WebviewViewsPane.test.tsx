/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {StyleSheet} from 'react-native';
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
  getExtHostStatus: jest.fn(() => ({state: 'ready'})),
  onExtHostReady: jest.fn(() => () => {}),
  onExtHostStatus: jest.fn(() => () => {}),
  describeExtHostStatus: jest.fn((s: {state: string; lastError?: string}) => `Extension host ${s.state}: ${s.lastError}`),
}));
jest.mock('../../host/extensions', () => ({
  contributedViews: jest.fn(() => []),
  listExtensions: jest.fn(() => [{id: 'pub.man', name: 'Man Ext', location: 'file:///data/extensions/pub.man'}]),
  needsNative: jest.fn(() => false),
  readRowInfo: jest.fn(async () => ({description: '', icon: '', categories: []})),
  subscribeExtensions: jest.fn(() => () => {}),
}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => null)}));
jest.mock('../../host/commands', () => ({executeCommand: jest.fn(async () => undefined)}));

import {handleTreeViewEvent, resetTreeViews} from '../../host/extTreeViews';
import {getExtWebview, handleWebviewEvent, resetExtWebviews} from '../../host/extWebviews';
import {OpenViewContent, RestartExtHostAction, WebviewViewsPane, type ViewRow} from '../WebviewViewsPane';

const {getExtHostStatus, invokeMainThread, isWorkspaceTrusted, onExtHostReady, onExtHostStatus, setWorkspaceTrust} =
  jest.requireMock('../../host/extHost');
const {executeCommand} = jest.requireMock('../../host/commands');
const {contributedViews} = jest.requireMock('../../host/extensions');
const {getPublishedIdentity} = jest.requireMock('../../core/workspace');
const PROVIDER = {type: 'webviewViewProvider', viewType: 'x.view', extensionId: 'pub.ext'};

let root: ReactTestRenderer.ReactTestRenderer;

const onOpen = jest.fn();
const onShowExtensions = jest.fn();
const onClose = jest.fn();
const WEBVIEW_ROW: ViewRow = {viewType: 'x.view', extensionId: 'pub.ext', title: 'X View'};

async function render() {
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(<WebviewViewsPane onOpen={onOpen} onShowExtensions={onShowExtensions} />);
  });
}

async function renderContent(view: ViewRow) {
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(<OpenViewContent view={view} onClose={onClose} />);
  });
}

function find(testID: string) {
  return root.root.findAll(n => n.props.testID === testID);
}

afterEach(async () => {
  await ReactTestRenderer.act(() => {
    root?.unmount();
  });
});

beforeEach(() => {
  resetExtWebviews();
  resetTreeViews();
  jest.clearAllMocks();
  invokeMainThread.mockImplementation(async () => null);
  contributedViews.mockReturnValue([]);
  isWorkspaceTrusted.mockReturnValue(true);
  getPublishedIdentity.mockReturnValue(null);
  getExtHostStatus.mockReturnValue({state: 'ready'});
  onExtHostReady.mockReturnValue(() => {});
  onExtHostStatus.mockReturnValue(() => {});
});

test('shows the empty text with no providers', async () => {
  await render();
  expect(find('webview-empty').length).toBeGreaterThan(0);
});

describe('empty Extension Views list', () => {
  test('explains the empty list and Browse extensions switches to the extensions activity', async () => {
    await render();
    expect(JSON.stringify(root.toJSON())).toContain('No extension adds a view yet');
    expect(find('webview-starting')).toHaveLength(0);
    const button = root.root.findByProps({accessibilityLabel: 'Browse extensions'});
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
    await ReactTestRenderer.act(async () => {
      button.props.onPress();
    });
    expect(onShowExtensions).toHaveBeenCalledTimes(1);
  });

  test('shows "Starting extensions..." while the host starts and swaps when it is ready', async () => {
    getExtHostStatus.mockReturnValue({state: 'starting'});
    let ready = () => {};
    onExtHostReady.mockImplementation((fn: () => void) => {
      ready = fn;
      return () => {};
    });
    await render();
    expect(JSON.stringify(root.toJSON())).toContain('Starting extensions...');
    expect(JSON.stringify(root.toJSON())).not.toContain('No extension adds a view yet');
    getExtHostStatus.mockReturnValue({state: 'ready'});
    await ReactTestRenderer.act(async () => {
      ready();
    });
    expect(find('webview-starting')).toHaveLength(0);
    expect(JSON.stringify(root.toJSON())).toContain('No extension adds a view yet');
  });

  function captureStatus() {
    const listener: {fn: (s: {state: string; lastError?: string}) => void} = {fn: () => {}};
    onExtHostStatus.mockImplementation((fn: typeof listener.fn) => {
      listener.fn = fn;
      return () => {};
    });
    return listener;
  }

  test('starting -> crashed swaps the starting text for the crash text', async () => {
    getExtHostStatus.mockReturnValue({state: 'starting'});
    const listener = captureStatus();
    await render();
    expect(find('webview-starting').length).toBeGreaterThan(0);
    await ReactTestRenderer.act(async () => {
      listener.fn({state: 'crashed', lastError: 'exited (1)'});
    });
    expect(find('webview-starting')).toHaveLength(0);
    expect(find('webview-empty')).toHaveLength(0);
    expect(JSON.stringify(root.toJSON())).toContain('Extension host crashed: exited (1)');
  });

  test('starting -> ready via the status listener shows the empty state', async () => {
    getExtHostStatus.mockReturnValue({state: 'starting'});
    const listener = captureStatus();
    await render();
    await ReactTestRenderer.act(async () => {
      listener.fn({state: 'ready'});
    });
    expect(find('webview-starting')).toHaveLength(0);
    expect(find('webview-crashed')).toHaveLength(0);
    expect(find('webview-empty').length).toBeGreaterThan(0);
  });

  test('a listed view hides the empty state even while the host starts', async () => {
    getExtHostStatus.mockReturnValue({state: 'starting'});
    contributedViews.mockReturnValue([{id: 'm.view', name: 'Manifest View', type: 'webview', extensionId: 'pub.man'}]);
    await render();
    expect(find('webview-starting')).toHaveLength(0);
    expect(find('webview-empty')).toHaveLength(0);
    expect(find('webview-provider-m.view').length).toBeGreaterThan(0);
  });
});

test('a runtime-only provider is not listed', async () => {
  await render();
  await ReactTestRenderer.act(() => {
    handleWebviewEvent(PROVIDER);
  });
  expect(find('webview-provider-x.view')).toHaveLength(0);
  expect(find('webview-empty').length).toBeGreaterThan(0);
  expect(JSON.stringify(root.toJSON())).toContain('No extension adds a view yet');
});

test('pressing a view hands its row to onOpen', async () => {
  contributedViews.mockReturnValue([{id: 'x.view', name: 'X View', type: 'webview', extensionId: 'pub.ext'}]);
  await render();
  await ReactTestRenderer.act(async () => {
    find('webview-provider-x.view')[0].props.onPress();
  });
  expect(onOpen).toHaveBeenCalledWith({viewType: 'x.view', extensionId: 'pub.ext', title: 'X View', tree: false});
  expect(invokeMainThread).not.toHaveBeenCalled();
});

test('a view tab resolves the webview and unmounting disposes it', async () => {
  await renderContent(WEBVIEW_ROW);
  expect(invokeMainThread).toHaveBeenCalledWith('resolveWebviewView', {viewType: 'x.view', handle: 'view-1'});
  await ReactTestRenderer.act(() => {
    handleWebviewEvent({type: 'webviewHtml', handle: 'view-1', html: '<p>hi</p>'});
  });
  expect(find('ext-webview-view-1').length).toBeGreaterThan(0);
  await ReactTestRenderer.act(() => {
    root.unmount();
  });
  expect(getExtWebview('view-1')).toBeUndefined();
});

test('a failed resolve shows the error', async () => {
  invokeMainThread.mockRejectedValueOnce(new Error('boom'));
  await renderContent(WEBVIEW_ROW);
  expect(find('webview-error')[0].props.children).toBe('boom');
});

test('a resolve with no answer shows the error', async () => {
  invokeMainThread.mockResolvedValueOnce(undefined);
  await renderContent(WEBVIEW_ROW);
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
  expect(find('tree-provider-m.tree').length).toBeGreaterThan(0);
  expect(JSON.stringify(root.toJSON())).toContain('Manifest View');
  expect(JSON.stringify(root.toJSON())).not.toContain('pub.man · m.view');
});

test('two views of one extension sit under one header with the extension name', async () => {
  contributedViews.mockReturnValue([
    {id: 'm.view', name: 'Manifest View', type: 'webview', extensionId: 'pub.man'},
    {id: 'm.tree', name: 'Tree View', type: 'tree', extensionId: 'pub.man'},
  ]);
  await render();
  const group = root.root.findAll(n => n.props.testID === 'extension-views-pub.man' && typeof n.type === 'string');
  expect(group).toHaveLength(1);
  const texts = group[0].findAll(n => String(n.type) === 'Text').map(n => n.props.children).filter(t => t.length > 1);
  expect(texts).toEqual(['Man Ext', '2 views', 'Manifest View', 'Tree View']);
  expect(find('extension-views-intro').length).toBeGreaterThan(0);
  expect(find('webview-provider-m.view').length).toBeGreaterThan(0);
  expect(find('tree-provider-m.tree').length).toBeGreaterThan(0);
  expect(JSON.stringify(root.toJSON()).split('Man Ext')).toHaveLength(2);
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

test('a view tab whose webview is gone after a restart closes', async () => {
  await renderContent(WEBVIEW_ROW);
  await ReactTestRenderer.act(() => {
    handleWebviewEvent({type: 'webviewHtml', handle: 'view-1', html: '<p>hi</p>'});
  });
  expect(onClose).not.toHaveBeenCalled();
  await ReactTestRenderer.act(() => {
    resetExtWebviews();
  });
  expect(onClose).toHaveBeenCalledTimes(1);
});

describe('tree views', () => {
  const ROOTS = [
    {handle: 'r1', label: 'Folder', description: 'dir', collapsible: true, hasCommand: false},
    {handle: 'r2', label: 'Leaf', collapsible: false, hasCommand: true},
  ];
  const CHILDREN = [{handle: 'c1', label: 'Child', collapsible: false, hasCommand: false}];

  function answer(roots = ROOTS) {
    invokeMainThread.mockImplementation(async (name: string, args: {handle?: string}) =>
      name === 'treeChildren' ? (args.handle ? CHILDREN : roots) : null,
    );
  }

  async function openTree() {
    await renderContent({viewType: 'm.tree', extensionId: 'pub.man', title: 'Tree View', tree: true});
  }

  test('opening a tree loads the roots, sets it visible and Back hides it', async () => {
    answer();
    await openTree();
    expect(invokeMainThread).toHaveBeenCalledWith('treeChildren', {viewId: 'm.tree', handle: undefined});
    expect(invokeMainThread).toHaveBeenCalledWith('treeSetVisible', {viewId: 'm.tree', visible: true});
    expect(find('tree-title')[0].props.children).toBe('Tree View');
    const row = find('tree-row-r1')[0];
    expect(row.props.accessibilityLabel).toBe('Folder');
    expect(JSON.stringify(root.toJSON())).toContain('dir');
    await ReactTestRenderer.act(async () => {
      find('tree-back')[0].props.onPress();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('tapping a collapsible row loads its children once, tapping again collapses it', async () => {
    answer();
    await openTree();
    expect(find('tree-row-r1')[0].props.accessibilityState).toMatchObject({expanded: false});
    await ReactTestRenderer.act(async () => {
      find('tree-row-r1')[0].props.onPress();
    });
    expect(invokeMainThread).toHaveBeenCalledWith('treeChildren', {viewId: 'm.tree', handle: 'r1'});
    expect(find('tree-row-c1').length).toBeGreaterThan(0);
    expect(find('tree-row-r1')[0].props.accessibilityState).toMatchObject({expanded: true});
    await ReactTestRenderer.act(async () => {
      find('tree-row-r1')[0].props.onPress();
    });
    expect(find('tree-row-c1')).toHaveLength(0);
    await ReactTestRenderer.act(async () => {
      find('tree-row-r1')[0].props.onPress();
    });
    expect(invokeMainThread.mock.calls.filter((c: any[]) => c[0] === 'treeChildren' && c[1].handle === 'r1')).toHaveLength(1);
    expect(find('tree-row-c1').length).toBeGreaterThan(0);
  });

  test('tapping a row with a command sends treeItemClick; every row is at least 44 high', async () => {
    answer();
    await openTree();
    await ReactTestRenderer.act(async () => {
      find('tree-row-r2')[0].props.onPress();
    });
    expect(invokeMainThread).toHaveBeenCalledWith('treeItemClick', {viewId: 'm.tree', handle: 'r2'});
    const style = StyleSheet.flatten(find('tree-row-r2').find(n => typeof n.type === 'string')!.props.style);
    expect(style.minHeight).toBeGreaterThanOrEqual(44);
  });

  test('a refresh event reloads the roots and the open nodes; message and title show', async () => {
    answer();
    await openTree();
    await ReactTestRenderer.act(() => {
      handleTreeViewEvent({type: 'treeViewProvider', viewId: 'm.tree'});
    });
    await ReactTestRenderer.act(async () => {
      find('tree-row-r1')[0].props.onPress();
    });
    answer([{handle: 'r3', label: 'New', collapsible: false, hasCommand: false}]);
    await ReactTestRenderer.act(async () => {
      handleTreeViewEvent({type: 'treeViewRefresh', viewId: 'm.tree'});
      handleTreeViewEvent({type: 'treeViewMessage', viewId: 'm.tree', message: 'Nothing here'});
      handleTreeViewEvent({type: 'treeViewTitle', viewId: 'm.tree', title: 'Renamed'});
      handleTreeViewEvent({type: 'treeViewBadge', viewId: 'm.tree', badge: 2});
    });
    expect(find('tree-row-r3').length).toBeGreaterThan(0);
    expect(find('tree-row-r1')).toHaveLength(0);
    expect(find('tree-message')[0].props.children).toBe('Nothing here');
    expect(find('tree-title')[0].props.children).toBe('Renamed (2)');
    const asked = invokeMainThread.mock.calls.filter((c: any[]) => c[0] === 'treeChildren' && c[1].handle === 'r1');
    expect(asked.length).toBeGreaterThanOrEqual(2);
  });

  test('a failed load shows the error', async () => {
    invokeMainThread.mockImplementation(async (name: string) => {
      if (name === 'treeChildren') {
        throw new Error('no tree');
      }
      return null;
    });
    await openTree();
    expect(find('tree-error')[0].props.children).toBe('no tree');
  });
});
