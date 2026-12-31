/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('react-native-webview', () => ({WebView: () => null}));
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0})}));
jest.mock('../WebviewViewsPane', () => ({ExtensionIcon: () => null}));
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: {}}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({__esModule: true, default: {}}));
jest.mock('../AgentPane', () => ({...jest.requireActual('../AgentPane'), NewSessionPicker: () => null}));

import {chromeTokens} from '../../host/themes';
import type {AgentSession} from '../agentSessions';
import {agentsBack, currentSession, enterAgents, leaveAgents, openedFile} from '../agentsMode';
import {AgentsBar, AgentsEmpty, AgentsStarting} from '../AgentsWindow';
import {backTarget} from '../layout';
import {TitleBar} from '../shell/TitleBar';

const groups = ['a', 'b'].map(id => ({extensionId: `pub.${id}`, name: `Agent ${id}`, views: []}));
const S = (id: string, kind: 'panel' | 'view' = 'panel'): AgentSession => ({key: `${kind}:${id}`, kind, id, title: id, extensionId: 'pub.a'});
const noop = () => {};
const commands = {enabled: () => true, run: jest.fn(), checked: () => undefined, shortcut: () => undefined} as never;

let root: ReactTestRenderer.ReactTestRenderer;
const mount = (element: React.ReactElement) =>
  ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(element);
  });
const button = (testID: string) => root.root.findAll(n => n.props.testID === testID && typeof n.props.onPress === 'function')[0];
const press = (testID: string) => ReactTestRenderer.act(async () => button(testID).props.onPress());
afterEach(() => ReactTestRenderer.act(() => root?.unmount()));

const bar = (props: Partial<React.ComponentProps<typeof AgentsBar>> = {}) => (
  <AgentsBar
    session={S('Fix login')}
    sessions={[S('Fix login')]}
    groups={groups}
    changes={3}
    appActions={['Files', 'Command palette', 'Terminal'].map(label => ({label, onPress: noop}))}
    commands={commands}
    onAppMenu={noop}
    onBack={noop}
    onSessions={noop}
    onChanges={noop}
    onStart={noop}
    onCloseSession={noop}
    {...props}
  />
);

test('US2-AC2: every action of the app bar is in More', async () => {
  jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default.measureInWindow.mockImplementation(
    (done: (...r: number[]) => void) => done(30, 40, 100, 36),
  );
  await mount(
    <TitleBar
      tokens={chromeTokens()}
      workspaceName="ws"
      openFile={null}
      debugStopped={false}
      commands={commands}
      press={() => ({onPress: noop})}
      onSearch={noop}
      onRun={noop}
      onContinueDebug={noop}
      onStopDebug={noop}
      onMenu={noop}
    />,
  );
  const actions = [...new Set(root.root.findAll(n => typeof n.props.onPress === 'function' && n.props.accessibilityLabel).map(n => n.props.accessibilityLabel))];
  expect(actions.length).toBeGreaterThanOrEqual(5);
  await ReactTestRenderer.act(() => root.unmount());
  await mount(bar());
  await press('agents-more');
  const rows = root.root.findAll(n => typeof n.props.title === 'string' && typeof n.props.onPress === 'function').map(n => n.props.title);
  expect(rows[0]).toBe('Close session');
  // The search box's job (the command list) is More's "Command palette".
  expect(actions.filter(a => !rows.includes(a === 'Search ws' ? 'Command palette' : a))).toEqual([]);
});

test('the bar is one 56 dp row of 48 dp targets, and Changes says it counts the workspace', async () => {
  await mount(bar());
  expect(StyleSheet.flatten(root.root.findAll(n => n.props.testID === 'agents-bar')[0].props.style).height).toBe(56);
  for (const id of ['agents-back', 'agents-title', 'agents-changes', 'agents-new', 'agents-more']) {
    const style = StyleSheet.flatten(button(id).props.style);
    expect(style.minHeight ?? style.height).toBeGreaterThanOrEqual(48);
    if (id !== 'agents-title') {
      expect(style.minWidth ?? style.width).toBeGreaterThanOrEqual(48);
    }
  }
  expect(button('agents-changes').props.accessibilityLabel).toBe('Changes in the workspace, 3 files');
  expect(button('agents-title').props.accessibilityLabel).toBe('Fix login, Agent a. Show sessions');
});

test('FR-5: closing a session that waits asks first, also from the window', async () => {
  jest.requireActual('@react-native/jest-preset/jest/MockNativeMethods').default.measureInWindow.mockImplementation(
    (done: (...r: number[]) => void) => done(30, 40, 100, 36),
  );
  const onCloseSession = jest.fn();
  const waiting: AgentSession = {...S('Fix login'), signal: 'waiting'};
  const close = async () => {
    await press('agents-more');
    await ReactTestRenderer.act(async () => root.root.findAll(n => n.props.title === 'Close session' && typeof n.props.onPress === 'function')[0].props.onPress());
  };
  await mount(bar({session: waiting, sessions: [waiting], onCloseSession}));
  await close();
  expect(onCloseSession).not.toHaveBeenCalled();
  await press('close-session-confirm');
  expect(onCloseSession).toHaveBeenCalledWith(waiting);
  onCloseSession.mockClear();
  await ReactTestRenderer.act(() => root.update(bar({onCloseSession})));
  await close();
  expect(onCloseSession).toHaveBeenCalledTimes(1);
});

test('US2-AC9: with no session there is one button per agent; while one starts they give way to its name', async () => {
  const onStart = jest.fn();
  await mount(<AgentsEmpty groups={groups} starting={null} onStart={onStart} />);
  expect(JSON.stringify(root.toJSON())).toContain('No sessions yet');
  await press('agents-start-pub.b');
  expect(onStart).toHaveBeenCalledWith(groups[1]);
  await ReactTestRenderer.act(() => root.update(<AgentsEmpty groups={groups} starting={{group: groups[1], failed: false}} onStart={onStart} />));
  expect(JSON.stringify(root.toJSON())).toContain('Starting Agent b');
  expect(button('agents-start-pub.a')).toBeUndefined();
});

test('a further session that starts, or does not, says so under the bar, with Retry', async () => {
  const onRetry = jest.fn();
  await mount(<AgentsStarting starting={{group: groups[0], failed: false}} onRetry={onRetry} />);
  expect(JSON.stringify(root.toJSON())).toContain('Starting Agent a');
  expect(button('agents-start-retry')).toBeUndefined();
  await ReactTestRenderer.act(() => root.update(<AgentsStarting starting={{group: groups[0], failed: true}} onRetry={onRetry} />));
  expect(JSON.stringify(root.toJSON())).toContain('Could not start a Agent a session');
  await press('agents-start-retry');
  expect(onRetry).toHaveBeenCalledWith(groups[0]);
});

test('US2-AC10: closing the shown session leaves the last opened one, and none when it was the only one', () => {
  expect(currentSession([S('p1'), S('p2'), S('v1', 'view')], null, 'p2')?.id).toBe('p2');
  expect(currentSession([S('p1'), S('v1', 'view')], 'v1', 'p1')?.id).toBe('v1');
  expect(currentSession([S('p1'), S('v1', 'view')], null, 'gone')?.id).toBe('v1');
  expect(currentSession([], null, null)).toBeUndefined();
});

test('US2-AC6: coming back from a file shows the session the user left, not the newest one', () => {
  expect(currentSession([S('p1'), S('p2')], null, null, 'panel:p1')?.id).toBe('p1');
  expect(currentSession([S('p1'), S('p2')], null, null, 'panel:gone')?.id).toBe('p2');
});

test('US2-AC8: Back closes the drawer, then the panel, then a file opened from the window, then the window', () => {
  const layers = {overlay: false, drawer: true, diff: true, panel: true, agents: true};
  expect(backTarget(layers)).toBe('drawer');
  expect(backTarget({...layers, drawer: false})).toBe('panel');
  expect(backTarget({...layers, drawer: false, panel: false})).toBe('agents');
  const away = openedFile(enterAgents());
  expect(agentsBack(away)).toBe('return');
  expect(agentsBack(enterAgents())).toBe('leave');
  expect(agentsBack(leaveAgents())).toBeNull();
  expect(openedFile('closed')).toBe('closed');
  expect(backTarget({overlay: false, drawer: false, diff: true, panel: true})).toBe('diff');
});
