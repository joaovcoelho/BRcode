/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {expectHouse} from '../testing/expectHouse';
import React from 'react';
import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('react-native-webview', () => ({WebView: () => null}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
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
  needsNative: jest.fn(() => false),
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
jest.mock('../../host/commands', () => {
  const core = jest.requireActual('../../core/commands');
  return {executeCommand: jest.fn(async () => undefined), getContext: core.getContext, subscribeContext: core.subscribeContext};
});
jest.mock('../../host/agentGuide', () => ({homeSkills: jest.fn(async () => [{name: 'brcode', path: '/data/home/.agents/skills/brcode/SKILL.md'}])}));
jest.mock('../../host/extWebviews', () => ({
  disposeWebviewView: jest.fn(),
  getExtWebview: jest.fn(),
  resolveWebviewView: jest.fn(),
  subscribeExtWebviews: jest.fn(() => () => {}),
  listWebviewPanels: jest.fn(() => []),
  listOpenViewWebviews: jest.fn(() => []),
  disposeExtWebviewPanel: jest.fn(),
  reportViewVisible: jest.fn(),
}));

import {agentWaiting, AgentPane} from '../AgentPane';
import {openViewIn, type OpenViewsState} from '../shell/useOpenViews';
import {setContext} from '../../core/commands';
import {executeCommand} from '../../host/commands';
import {disposeExtWebviewPanel, listWebviewPanels, subscribeExtWebviews, type ExtWebviewDTO} from '../../host/extWebviews';
import {useExtensionPrompts} from '../../host/quickInput';
import {showMessage} from '../../host/messages';
import {cancelRequests, usePanels} from '../../services/panels';

const {contributedViews, needsNative, readManifestCommands} = jest.requireMock('../../host/extensions');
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
const onCloseView = jest.fn();
const onSelectPanel = jest.fn();
const panel = (handle: string, title: string, extensionId = 'pub.ai'): ExtWebviewDTO => ({handle, kind: 'panel', viewType: 'x', title, extensionId, html: ''});

async function render(openViews: (typeof AI_VIEW)[] = [], panels: ExtWebviewDTO[] = []) {
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(
      <AgentPane
        onOpen={onOpen}
        onShowExtensions={onShowExtensions}
        openViews={openViews}
        activeViewId={null}
        onSelectView={onSelectView}
        onCloseView={onCloseView}
        webviewPanels={panels}
        extPanelHandle={null}
        onSelectPanel={onSelectPanel}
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

const press = (testID: string) =>
  ReactTestRenderer.act(async () => {
    find(testID).find(n => typeof n.props.onPress === 'function')!.props.onPress();
  });

const texts = (testID: string) =>
  find(testID)[0]
    .findAll(n => String(n.type) === 'Text')
    .map(n => n.props.children)
    .filter(t => typeof t === 'string' && t.length > 1);
const labelled = (testID: string) => find(testID).find(n => n.props.accessibilityLabel)!.props;

test('shows a row for an AI-category extension, hides a non-AI one, and opens its only view', async () => {
  await render();
  expect(find('agent-card-pub.theme')).toHaveLength(0);
  const row = labelled('agent-row-pub.ai');
  expect(row.accessibilityLabel).toBe('Open AI Helper');
  expect(StyleSheet.flatten(row.style).minHeight).toBeGreaterThanOrEqual(48);
  await press('agent-row-pub.ai');
  expect(onOpen).toHaveBeenCalledWith(AI_VIEW);
});

test('US4-AC3: of two views with one name only the one whose condition holds is offered', async () => {
  contributedViews.mockReturnValue([
    {id: 'ai.a', name: 'AI', type: 'webview', extensionId: 'pub.ai', location: 'Side bar', when: 'ai.noSecondary'},
    {id: 'ai.b', name: 'AI', type: 'webview', extensionId: 'pub.ai', location: 'Secondary side bar', when: '!ai.noSecondary'},
  ]);
  await render();
  await press('agent-row-pub.ai');
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({viewType: 'ai.b', title: 'AI'}));
  // The extension sets its condition later: the panel follows without being reopened.
  await ReactTestRenderer.act(async () => setContext('ai.noSecondary', true));
  await press('agent-row-pub.ai');
  expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({viewType: 'ai.a', title: 'AI'}));
  await ReactTestRenderer.act(async () => setContext('ai.noSecondary', false));
});

test('US4-AC3: two shown views with one name get different labels', async () => {
  contributedViews.mockReturnValue([
    {id: 'ai.a', name: 'AI', type: 'webview', extensionId: 'pub.ai', location: 'Side bar'},
    {id: 'ai.b', name: 'AI', type: 'webview', extensionId: 'pub.ai', location: 'Panel'},
  ]);
  await render();
  await press('agent-row-pub.ai');
  expect([labelled('webview-provider-ai.a').accessibilityLabel, labelled('webview-provider-ai.b').accessibilityLabel]).toEqual([
    'Open view AI - Side bar',
    'Open view AI - Panel',
  ]);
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


test('play: an agent that needs a native program is tagged and noted, and still opens (US3-AC1)', async () => {
  contributedViews.mockReturnValue(AI_VIEWS);
  needsNative.mockReturnValue(true);
  await render();
  const text = JSON.stringify(root.toJSON());
  expect(text).toContain('Needs native program');
  expect(text).toContain("An agent marked 'Needs native program' cannot run on this phone. To use it, open a terminal, connect to your own computer with ssh, and run it there.");
  const row = root.root.findByProps({accessibilityLabel: 'Open AI Helper, Needs native program'});
  await ReactTestRenderer.act(async () => row.props.onPress());
  expect(onOpen).toHaveBeenCalled();
  needsNative.mockReturnValue(false);
});

test('play: no tag and no note for an agent without a native program; the empty page says what cannot run (US3-AC3)', async () => {
  contributedViews.mockReturnValue(AI_VIEWS);
  await render();
  expect(JSON.stringify(root.toJSON())).not.toContain('native program');
  contributedViews.mockReturnValue([]);
  await render();
  expect(JSON.stringify(root.toJSON())).toContain('In the Google Play edition, agents that need a native program cannot run on the phone.');
});

test('with one agent New session starts it at once: the view opens, then its New command runs', async () => {
  readManifestCommands.mockResolvedValue([
    {command: 'ai.settings', title: 'Open Settings'},
    {command: 'ai.newChat', title: 'New Chat'},
  ]);
  await render();
  expectHouse(root, 'New session'); // US4-AC2
  await press('new-session');
  expect(executeCommand).toHaveBeenCalledTimes(1);
  expect(executeCommand).toHaveBeenCalledWith('ai.newChat');
  expect(onOpen.mock.invocationCallOrder[0]).toBeLessThan((executeCommand as jest.Mock).mock.invocationCallOrder[0]);
  expect(onOpen).toHaveBeenCalledWith(AI_VIEW);
});

test('an agent with no New command only opens its view', async () => {
  readManifestCommands.mockResolvedValue([{command: 'ai.newFile', title: 'New File'}]);
  await render();
  await press('new-session');
  expect(executeCommand).not.toHaveBeenCalled();
  expect(onOpen).toHaveBeenCalledWith(AI_VIEW);
});

const TAB_COMMAND = [{command: 'ai.newChat', title: 'New Chat'}, {command: 'ai.tab', title: 'Open in New Tab'}];

test('US1-AC1: an agent that opens tabs gets a further one, and it comes to the front', async () => {
  readManifestCommands.mockResolvedValue(TAB_COMMAND);
  let changed = () => {};
  (subscribeExtWebviews as jest.Mock).mockImplementation(fn => {
    changed = fn;
    return () => {};
  });
  (listWebviewPanels as jest.Mock).mockReturnValue([panel('p1', 'Fix login')]);
  await render([], [panel('p1', 'Fix login')]);
  await press('new-session');
  await press('new-session');
  expect((executeCommand as jest.Mock).mock.calls).toEqual([['ai.tab']]);
  expect(onOpen).not.toHaveBeenCalled();
  expect(texts('agent-starting')).toEqual(['Starting AI Helper']);
  (listWebviewPanels as jest.Mock).mockReturnValue([panel('p1', 'Fix login'), panel('p2', 'Untitled', 'PUB.ai')]);
  await ReactTestRenderer.act(async () => changed());
  expect(onSelectPanel).toHaveBeenCalledWith('p2');
  expect(find('agent-starting')).toHaveLength(0);
});

test('US1-AC8: a session that never opens says so after 10 seconds and can be retried', async () => {
  jest.useFakeTimers();
  try {
    readManifestCommands.mockResolvedValue(TAB_COMMAND);
    (listWebviewPanels as jest.Mock).mockReturnValue([panel('p1', 'Fix login')]);
    (executeCommand as jest.Mock).mockReturnValue(new Promise(() => {}));
    await render([], [panel('p1', 'Fix login')]);
    await press('new-session');
    await ReactTestRenderer.act(async () => jest.advanceTimersByTime(9_999));
    expect(texts('agent-starting')).toEqual(['Starting AI Helper']);
    await ReactTestRenderer.act(async () => jest.advanceTimersByTime(1));
    expect(texts('agent-starting')).toEqual(['Could not start a AI Helper session', 'Retry']);
    expect(find('agent-session-p1').length).toBeGreaterThan(0);
    await press('agent-start-retry');
    expect(executeCommand).toHaveBeenCalledTimes(2);
  } finally {
    (executeCommand as jest.Mock).mockResolvedValue(undefined);
    jest.useRealTimers();
  }
});

test('US1-AC5: the choice says when an agent replaces its one conversation', async () => {
  const {listExtensions, readRowInfo} = jest.requireMock('../../host/extensions');
  readRowInfo.mockResolvedValue({description: '', icon: '', categories: ['ai']});
  readManifestCommands.mockImplementation(async (e: {id: string}) => (e.id === 'pub.ai' ? [{command: 'n', title: 'New Conversation'}] : TAB_COMMAND));
  expect(listExtensions()).toHaveLength(2);
  await render([AI_VIEW, {viewType: 'theme.view', extensionId: 'pub.theme', title: 'Other', tree: false}]);
  await press('new-session');
  expect(labelled('new-session-pub.ai').accessibilityLabel).toBe('AI Helper - replaces the current conversation');
  expect(labelled('new-session-pub.theme').accessibilityLabel).toBe('Pretty Theme');
  let open: OpenViewsState = {views: [AI_VIEW], activeId: null};
  onOpen.mockImplementation(view => {
    open = openViewIn(open, view);
  });
  await press('new-session-pub.ai');
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(open.views).toEqual([AI_VIEW]);
  onOpen.mockReset();
  readRowInfo.mockImplementation(async (e: {id: string}) => ({description: '', icon: '', categories: e.id === 'pub.ai' ? ['ai'] : ['Themes']}));
});

test('panels of agents are sessions, those of other extensions are not, and equal titles are numbered', async () => {
  await render([AI_VIEW], [panel('p1', 'Untitled'), panel('p2', 'Untitled'), panel('p3', 'Colours', 'pub.theme')]);
  expect(labelled('agent-session-p1').accessibilityLabel).toBe('Untitled, AI Helper');
  expect(labelled('agent-session-p2').accessibilityLabel).toBe('Untitled 2, AI Helper');
  expect(find('agent-session-p3')).toHaveLength(0);
  await press('agent-session-p2');
  expect(onSelectPanel).toHaveBeenCalledWith('p2');
});

const closeFromMenu = async (id: string) => {
  jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default.measureInWindow.mockImplementation(
    (done: (...r: number[]) => void) => done(30, 40, 100, 36),
  );
  const more = find(`agent-session-more-${id}`).find(n => typeof n.props.onPress === 'function')!;
  await ReactTestRenderer.act(async () => more.props.onPress());
  const item = root.root.findAll(n => n.props.title === 'Close session' && typeof n.props.onPress === 'function')[0];
  await ReactTestRenderer.act(async () => item.props.onPress());
};

test('US1-AC6 and AC7: an idle session closes at once, a waiting one asks first and Cancel keeps it', async () => {
  await render([], [panel('p1', 'Write tests')]);
  await closeFromMenu('p1');
  expect(disposeExtWebviewPanel).toHaveBeenCalledWith('p1');
  (disposeExtWebviewPanel as jest.Mock).mockClear();
  await ReactTestRenderer.act(async () => usePanels.setState({waiting: [request(1, 'pub.ai', 'AI Helper')]}));
  await closeFromMenu('p1');
  expect(disposeExtWebviewPanel).not.toHaveBeenCalled();
  await press('close-session-cancel');
  expect(disposeExtWebviewPanel).not.toHaveBeenCalled();
  expect(find('agent-session-p1').length).toBeGreaterThan(0);
  await closeFromMenu('p1');
  await press('close-session-confirm');
  expect(disposeExtWebviewPanel).toHaveBeenCalledWith('p1');
});

test('FR-5: with two sessions of a working agent, closing either asks: BRcode cannot tell which one works', async () => {
  useExtensionPrompts.setState({progress: {1: {extensionName: 'ai helper'}}});
  await render([], [panel('p1', 'Fix login'), panel('p2', 'Write tests')]);
  for (const id of ['p1', 'p2']) {
    await closeFromMenu(id);
    expect(disposeExtWebviewPanel).not.toHaveBeenCalled();
    await press('close-session-cancel');
  }
});

test('Needs input lists only agent extensions requests and counts them for the Agent badge', async () => {
  usePanels.setState({waiting: [request(1, 'PUB.ai', 'AI Helper'), request(2, 'pub.theme', 'Pretty Theme')]});
  await render();
  const labels = find('agent-needs-input')[0].findAll(n => !!n.props.accessibilityLabel).map(n => n.props.accessibilityLabel);
  expect(labels).toContain('Respond to AI Helper, Enter text: Need a key');
  expect(labels.join()).not.toContain('Pretty Theme');
  const count = agentWaiting(usePanels.getState().waiting, ['pub.ai']).length;
  expect(count).toBe(1);
});

test('Sessions shows an open agent view with its status and a tap selects it', async () => {
  usePanels.setState({waiting: [request(1, 'pub.ai', 'AI Helper')]});
  await render([AI_VIEW]);
  expect(labelled('agent-session-ai.chat').accessibilityLabel).toBe('Chat, AI Helper, Waiting for you');
  await press('agent-session-ai.chat');
  expect(onSelectView).toHaveBeenCalledWith('ai.chat');
});

test('Working shows on the session only when the agent has exactly one', async () => {
  useExtensionPrompts.setState({progress: {1: {extensionName: 'ai helper'}}});
  await render([AI_VIEW]);
  expect(labelled('agent-session-ai.chat').accessibilityLabel).toBe('Chat, AI Helper, Working');
  await ReactTestRenderer.act(() => root.unmount());
  await render([AI_VIEW], [panel('p1', 'Two')]);
  expect(labelled('agent-session-ai.chat').accessibilityLabel).toBe('Chat, AI Helper');
  expect(texts('agent-row-pub.ai')).toContain('Working');
});

const rowLabels = () => [
  ...new Set(
    find('agent-sessions')[0]
      .findAll(n => /^agent-session-(?!more)/.test(n.props.testID ?? '') && n.props.accessibilityLabel)
      .map(n => n.props.accessibilityLabel),
  ),
];

test('US3-AC2, AC6, AC8: waiting comes first, then finished, then other news; a silent session gets no word', async () => {
  const icon = (name: string) => ({restIcon: '/x/logo.svg', icon: `/x/${name}.svg`});
  await render([], [
    panel('p1', 'Quiet'),
    {...panel('p2', 'New look'), signal: icon('logo-blue')},
    {...panel('p3', 'Write tests'), signal: icon('logo-done')},
    {...panel('p4', 'Fix login'), signal: icon('logo-pending')},
  ]);
  expect(rowLabels()).toEqual([
    'Fix login, AI Helper, Waiting for you',
    'Write tests, AI Helper, Finished',
    'New look, AI Helper, New activity',
    'Quiet, AI Helper',
  ]);
});

const cardShown = () => find('agent-needs-input').some(n => typeof n.type === 'string');

test('US3-AC4: a message is answered from the list with its own button, and the extension gets the choice', async () => {
  usePanels.setState({direct: {until: 0}});
  const answer = showMessage({extensionId: 'pub.ai', extensionName: 'AI Helper', severity: 1, message: 'Allow this agent to use the network?', items: [{title: 'Allow', handle: 7}, {title: 'Deny', handle: 8}]}, jest.fn());
  await render();
  const id = usePanels.getState().waiting[0].id;
  expect(texts('agent-needs-input')).toEqual(expect.arrayContaining(['Allow', 'Deny']));
  expectHouse(root, 'Allow, AI Helper'); // US4-AC2
  await press(`answer-${id}-0`);
  await expect(answer).resolves.toBe(7);
  expect(usePanels.getState().waiting).toHaveLength(0);
  expect(cardShown()).toBe(false);
});

test('US3-AC7: a withdrawn message takes its card away', async () => {
  usePanels.setState({waiting: [request(1, 'pub.ai', 'AI Helper')]});
  await render();
  expect(cardShown()).toBe(true);
  await ReactTestRenderer.act(async () => cancelRequests(() => true));
  expect(cardShown()).toBe(false);
  expect(agentWaiting(usePanels.getState().waiting, ['pub.ai'])).toHaveLength(0);
});

test('with no session the list says so', async () => {
  await render();
  expect(texts('agent-sessions')).toEqual(['Sessions', 'No sessions yet']);
});

test('Customizations counts AGENTS.md, a workspace and a user skill, and two MCP servers, and opens a file (guide US2-AC2)', async () => {
  await render();
  const count = (kind: string) => find(`customization-${kind}`).find(n => n.props.accessibilityLabel)!.props.accessibilityLabel;
  expect(count('instructions')).toBe('Instructions, 1');
  expect(count('skills')).toBe('Skills, 2');
  expect(count('mcpFiles')).toBe('MCP Servers, 2');
  await press('customization-skills');
  expect(texts('agent-customizations')).toEqual(['Customizations', 'Instructions', 'Skills', 'Workspace', 'User', 'brcode', 'MCP Servers']);
  expect(labelled('customization-file-.claude/skills/x/SKILL.md').accessibilityLabel).toBe('Open x');
  await press('customization-file-/data/home/.agents/skills/brcode/SKILL.md');
  expect(onOpenFile).toHaveBeenLastCalledWith(expect.objectContaining({uri: 'file:///data/home/.agents/skills/brcode/SKILL.md'}));
  await press('customization-file-.claude/skills/x/SKILL.md');
  expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({uri: 'saf://root/.claude/skills/x/SKILL.md'}));
});

test('the list does not say "No sessions yet" while a manifest is still being read', async () => {
  const {listExtensions, readRowInfo} = jest.requireMock('../../host/extensions');
  const real = readRowInfo.getMockImplementation();
  // Another build of each, so nothing read before counts for them.
  const installed = listExtensions();
  listExtensions.mockReturnValue(installed.map((e: {location: string}) => ({...e, location: `${e.location}-new`})));
  // The agent's manifest is read, the other one not yet: the header shows, and the list may still grow.
  readRowInfo.mockImplementation((e: {id: string}) => (e.id === 'pub.ai' ? real(e) : new Promise(() => {})));
  await render();
  expect(texts('agent-sessions')).toEqual(['Sessions']);
  readRowInfo.mockImplementation(real);
  listExtensions.mockReturnValue(installed);
});

test('the rows stay while the host starts, at once on a second mount, with the state in the header', async () => {
  const {getExtHostStatus} = jest.requireMock('../../host/extHost');
  const {readRowInfo} = jest.requireMock('../../host/extensions');
  getExtHostStatus.mockReturnValue({state: 'starting'});
  await render([AI_VIEW]);
  await ReactTestRenderer.act(() => root.unmount());
  // The manifests answer late, as they do while the host starts.
  readRowInfo.mockImplementation(() => new Promise(() => {}));
  await render([AI_VIEW]);
  expect(find('agent-row-pub.ai').length).toBeGreaterThan(0);
  expect(find('webview-starting')).toHaveLength(0);
  expect(JSON.stringify(root.toJSON())).toContain('Sessions - Starting extensions...');
});
