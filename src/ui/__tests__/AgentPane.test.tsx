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
  readManifestCommands: jest.fn(async () => []),
}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: jest.fn(() => null)}));
jest.mock('../../host/workspace', () => ({
  getWorkspaceIdentity: jest.fn(() => ({safTreeUri: 'saf://root', folders: [{uri: 'saf://root'}], posixRoot: '/p'})),
}));
jest.mock('../../host/mirror', () => ({subscribeMirror: jest.fn(() => () => {}), getMirrorStatus: jest.fn(() => ({}))}));
jest.mock('../../host/files', () => ({
  ...jest.requireActual('../../host/files'),
  list: jest.fn(),
  read: jest.fn(),
}));
jest.mock('../../host/commands', () => ({executeCommand: jest.fn(async () => undefined)}));
jest.mock('../../host/extWebviews', () => ({
  disposeWebviewView: jest.fn(),
  getExtWebview: jest.fn(),
  resolveWebviewView: jest.fn(),
  subscribeExtWebviews: jest.fn(() => () => {}),
}));

import {agentWaiting, AgentPane} from '../AgentPane';
import {executeCommand} from '../../host/commands';
import {useExtensionPrompts} from '../../host/quickInput';
import {usePanels} from '../../services/panels';

const {contributedViews, readManifestCommands} = jest.requireMock('../../host/extensions');
const files = jest.requireMock('../../host/files');
const AI_VIEW = {viewType: 'ai.chat', extensionId: 'pub.ai', title: 'Chat', tree: false};
const AI_VIEWS = [
  {id: 'ai.chat', name: 'Chat', type: 'webview', extensionId: 'pub.ai'},
  {id: 'theme.view', name: 'Theme View', type: 'webview', extensionId: 'pub.theme'},
];
const request = (id: number, extensionId: string, extensionName: string) => ({
  id,
  at: Date.now(),
  show: jest.fn(),
  request: {extensionId, extensionName, kind: 'text' as const, reason: 'Need a key'},
});

// A workspace with AGENTS.md, one skill and an .mcp.json of two servers.
const TREE: Record<string, {name: string; type: 'file' | 'directory'}[]> = {
  'saf://root': [
    {name: 'AGENTS.md', type: 'file'},
    {name: '.claude', type: 'directory'},
    {name: '.mcp.json', type: 'file'},
  ],
  'saf://root/.claude': [{name: 'skills', type: 'directory'}],
  'saf://root/.claude/skills': [{name: 'x', type: 'directory'}],
  'saf://root/.claude/skills/x': [{name: 'SKILL.md', type: 'file'}],
};

let root: ReactTestRenderer.ReactTestRenderer;
const onOpen = jest.fn();
const onShowExtensions = jest.fn();
const onSelectView = jest.fn();
const onOpenFile = jest.fn();

async function render(openViews: (typeof AI_VIEW)[] = []) {
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(
      <AgentPane
        onOpen={onOpen}
        onShowExtensions={onShowExtensions}
        openViews={openViews}
        activeViewId={null}
        onSelectView={onSelectView}
        onOpenFile={onOpenFile}
      />,
    );
  });
}

const find = (testID: string) => root.root.findAll(n => n.props.testID === testID);

beforeEach(() => {
  jest.clearAllMocks();
  contributedViews.mockReturnValue(AI_VIEWS);
  readManifestCommands.mockResolvedValue([]);
  usePanels.setState({waiting: []});
  useExtensionPrompts.setState({progress: {}});
  files.list.mockImplementation(async (uri: string) =>
    (TREE[uri] ?? []).map(e => ({...e, uri: `${uri}/${e.name}`})),
  );
  files.read.mockResolvedValue({uri: '', encoding: 'utf8', text: '{"mcpServers": {"a": {}, "b": {}}}'});
});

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

const press = (testID: string) =>
  ReactTestRenderer.act(async () => {
    find(testID).find(n => typeof n.props.onPress === 'function')!.props.onPress();
  });

test('a chip opens the first view, then runs the matched New command', async () => {
  readManifestCommands.mockResolvedValue([
    {command: 'ai.settings', title: 'Open Settings'},
    {command: 'ai.newChat', title: 'New Chat'},
  ]);
  await render();
  const chip = find('new-session-pub.ai')[0];
  expect(chip.props.accessibilityLabel).toBe('New AI Helper session');
  expect(StyleSheet.flatten(chip.props.style).minHeight).toBeGreaterThanOrEqual(44);
  await press('new-session-pub.ai');
  expect(executeCommand).toHaveBeenCalledTimes(1);
  expect(executeCommand).toHaveBeenCalledWith('ai.newChat');
  expect(onOpen.mock.invocationCallOrder[0]).toBeLessThan((executeCommand as jest.Mock).mock.invocationCallOrder[0]);
  expect(onOpen).toHaveBeenCalledWith(AI_VIEW);
});

test('a chip with no New command only opens the view', async () => {
  readManifestCommands.mockResolvedValue([{command: 'ai.newFile', title: 'New File'}]);
  await render();
  await press('new-session-pub.ai');
  expect(executeCommand).not.toHaveBeenCalled();
  expect(onOpen).toHaveBeenCalledWith(AI_VIEW);
});

test('Needs input lists only agent extensions requests and counts them for the Agent badge', async () => {
  usePanels.setState({waiting: [request(1, 'PUB.ai', 'AI Helper'), request(2, 'pub.theme', 'Pretty Theme')]});
  await render();
  const labels = find('agent-needs-input')[0].findAll(n => !!n.props.accessibilityLabel).map(n => n.props.accessibilityLabel);
  expect(labels).toContain('Respond to AI Helper');
  expect(labels).not.toContain('Respond to Pretty Theme');
  const count = agentWaiting(usePanels.getState().waiting, ['pub.ai']).length;
  expect(count).toBe(1);
});

test('Sessions shows an open agent view with its status and a tap selects it', async () => {
  usePanels.setState({waiting: [request(1, 'pub.ai', 'AI Helper')]});
  await render([AI_VIEW]);
  const row = find('agent-session-ai.chat').find(n => n.props.accessibilityRole === 'button')!;
  expect(row.findAll(n => String(n.type) === 'Text').map(n => n.props.children)).toContain('Needs input');
  await press('agent-session-ai.chat');
  expect(onSelectView).toHaveBeenCalledWith('ai.chat');
});

test.each([
  ['Working', () => useExtensionPrompts.setState({progress: {1: {extensionName: 'ai helper'}}})],
  ['Open', () => undefined],
])('a session with no request reads %s', async (word, arrange) => {
  arrange();
  await render([AI_VIEW]);
  const row = find('agent-session-ai.chat').find(n => n.props.accessibilityRole === 'button')!;
  const texts = row.findAll(n => String(n.type) === 'Text').map(n => n.props.children);
  expect(texts).toContain(word);
});

test('Customizations counts AGENTS.md, one skill and two MCP servers and opens a file', async () => {
  await render();
  const count = (kind: string) => find(`customization-${kind}`).find(n => n.props.accessibilityLabel)!.props.accessibilityLabel;
  expect(count('instructions')).toBe('Instructions, 1');
  expect(count('skills')).toBe('Skills, 1');
  expect(count('mcpFiles')).toBe('MCP Servers, 2');
  await press('customization-skills');
  await press('customization-file-.claude/skills/x/SKILL.md');
  expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({uri: 'saf://root/.claude/skills/x/SKILL.md'}));
});
