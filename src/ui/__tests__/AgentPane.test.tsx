/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('react-native-webview', () => ({WebView: () => null}));
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {registerWebview: jest.fn(), unregisterWebview: jest.fn()},
}));
jest.mock('../../host/extHost', () => ({
  RESTART_EXT_HOST_COMMAND_ID: 'workbench.action.restartExtensionHost',
  isWorkspaceTrusted: jest.fn(() => true),
  setWorkspaceTrust: jest.fn(async () => ({})),
  getExtHostStatus: jest.fn(() => ({state: 'ready'})),
  onExtHostReady: jest.fn(() => () => {}),
  onExtHostStatus: jest.fn(() => () => {}),
  describeExtHostStatus: jest.fn(() => ''),
}));
jest.mock('../../host/extensions', () => ({
  contributedViews: jest.fn(() => []),
  listExtensions: jest.fn(() => [
    {id: 'pub.ai', name: 'AI Helper', location: 'file:///ext/pub.ai'},
    {id: 'pub.theme', name: 'Pretty Theme', location: 'file:///ext/pub.theme'},
  ]),
  readRowInfo: jest.fn(async (e: {id: string}) => ({
    description: '',
    icon: '',
    categories: e.id === 'pub.ai' ? ['Machine Learning', 'ai'] : ['Themes'],
  })),
  subscribeExtensions: jest.fn(() => () => {}),
}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => null)}));
jest.mock('../../host/commands', () => ({executeCommand: jest.fn(async () => undefined)}));
jest.mock('../../host/extWebviews', () => ({
  disposeWebviewView: jest.fn(),
  getExtWebview: jest.fn(),
  resolveWebviewView: jest.fn(),
  subscribeExtWebviews: jest.fn(() => () => {}),
}));

import {AgentPane} from '../AgentPane';

const {contributedViews} = jest.requireMock('../../host/extensions');

let root: ReactTestRenderer.ReactTestRenderer;
const onOpen = jest.fn();
const onShowExtensions = jest.fn();

async function render() {
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(<AgentPane onOpen={onOpen} onShowExtensions={onShowExtensions} />);
  });
}

const find = (testID: string) => root.root.findAll(n => n.props.testID === testID);

afterEach(async () => {
  await ReactTestRenderer.act(() => {
    root?.unmount();
  });
});

test('shows a card for an AI-category extension and hides a non-AI one', async () => {
  contributedViews.mockReturnValue([
    {id: 'ai.chat', name: 'Chat', type: 'webview', extensionId: 'pub.ai'},
    {id: 'theme.view', name: 'Theme View', type: 'webview', extensionId: 'pub.theme'},
  ]);
  await render();
  const card = root.root.findAll(n => n.props.testID === 'agent-card-pub.ai' && typeof n.type === 'string');
  expect(card).toHaveLength(1);
  expect(card[0].findAll(n => String(n.type) === 'Text').map(n => n.props.children).filter(t => t.length > 1)).toEqual(['AI Helper', 'pub', 'Chat']);
  expect(find('agent-card-pub.theme')).toHaveLength(0);
  expect(find('webview-provider-theme.view')).toHaveLength(0);
  const button = find('webview-provider-ai.chat')[0];
  expect(button.props.accessibilityLabel).toBe('Open view Chat');
  expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
  await ReactTestRenderer.act(async () => {
    button.props.onPress();
  });
  expect(onOpen).toHaveBeenCalledWith({viewType: 'ai.chat', extensionId: 'pub.ai', title: 'Chat', tree: false});
});

test('with no AI extension it shows the empty state and Open Extensions works', async () => {
  contributedViews.mockReturnValue([{id: 'theme.view', name: 'Theme View', type: 'webview', extensionId: 'pub.theme'}]);
  await render();
  expect(JSON.stringify(root.toJSON())).toContain('No agent extensions installed');
  await ReactTestRenderer.act(async () => {
    find('webview-open-extensions')[0].props.onPress();
  });
  expect(onShowExtensions).toHaveBeenCalled();
});
