/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../agentWork', () => ({
  onNotificationAction: jest.fn(),
  setAgentContext: jest.fn(),
  startAgentWork: jest.fn(),
  stopAgentWork: jest.fn(),
  stopPlan: jest.fn(),
  whenSessionsKnown: jest.fn(),
}));
jest.mock('../keyboard/controller', () => ({hide: jest.fn()}));
jest.mock('react-native/Libraries/Components/ToastAndroid/ToastAndroid', () => ({__esModule: true, default: {show: jest.fn(), LONG: 1}}));

import {expectHouse} from '../testing/expectHouse';
import {ActivityIndicator, Text, ToastAndroid} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {AgentWorkBridge} from '../AgentWorkBridge';
import {onNotificationAction, stopAgentWork, stopPlan, whenSessionsKnown, type UiAction} from '../agentWork';
import {hide} from '../keyboard/controller';

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};
const act = ReactTestRenderer.act;
const SESSION = {key: 'panel:p1', kind: 'panel' as const, id: 'p1', title: 'Fix login', extensionId: 'x'};
const calls = {onOpenSession: jest.fn(), onShowAgents: jest.fn(), onSessionClosed: jest.fn(), onUncover: jest.fn(), onKilledClose: jest.fn(), onDeviceCheck: jest.fn()};
let tree: ReactTestRenderer.ReactTestRenderer;
const said = () => (ToastAndroid.show as jest.Mock).mock.calls.map(c => c[0]);
let tap: (action: UiAction) => Promise<void>;
let known: () => Promise<void>;

const element = (sessions: (typeof SESSION)[], killed = false) => (
  <SafeAreaProvider initialMetrics={METRICS}>
    <AgentWorkBridge agents={[]} sessions={sessions} shownKey={null} killed={killed} {...calls} />
  </SafeAreaProvider>
);
const mount = (sessions = [SESSION], killed = false) =>
  act(() => {
    tree = ReactTestRenderer.create(element(sessions, killed));
  });
const texts = () => tree.root.findAllByType(Text).map(t => t.props.children);
const press = (label: string) => act(async () => tree.root.findAll(n => n.props.accessibilityLabel === label && !!n.props.onPress)[0].props.onPress());
const plan = (lines: string[], terminalIds: number[], restart: boolean) => ({lines, terminalIds, restart});

beforeEach(() => {
  jest.clearAllMocks();
  (onNotificationAction as jest.Mock).mockImplementation((fn: (a: UiAction) => void) => {
    tap = action => act(async () => fn(action));
    return () => {};
  });
  (whenSessionsKnown as jest.Mock).mockImplementation(
    () =>
      new Promise<void>(resolve => {
        known = () => act(async () => resolve());
      }),
  );
});
afterEach(() => act(() => tree.unmount()));

test('change 8: a known session opens at once; a toast is said', async () => {
  await mount();
  await tap({kind: 'openSession', key: 'panel:p1'});
  expect(calls.onOpenSession).toHaveBeenCalledWith('panel:p1');
  await tap({kind: 'toast', text: 'No alerts. See Device Check.'});
  expect(said()).toEqual(['No alerts. See Device Check.']);
});

test('change 8: "closed" is not said before the sessions are known', async () => {
  await mount([]);
  await tap({kind: 'openSession', key: 'panel:p1'});
  expect(calls.onShowAgents).toHaveBeenCalled();
  expect(said()).toEqual([]);
  // Renders while it waits do not open the list again.
  await act(() => tree.update(element([])));
  await act(() => tree.update(element([])));
  expect(calls.onShowAgents).toHaveBeenCalledTimes(1);
  await known();
  expect(said()).toEqual(['That session is closed']);
  expect(calls.onShowAgents).toHaveBeenCalledTimes(1);
  expect(calls.onSessionClosed).toHaveBeenCalledTimes(1);
});

test('change 8: a session that appears while waiting opens', async () => {
  await mount([]);
  await tap({kind: 'openSession', key: 'panel:p1'});
  await act(() => tree.update(element([SESSION])));
  expect(calls.onOpenSession).toHaveBeenCalledWith('panel:p1');
  expect(calls.onSessionClosed).not.toHaveBeenCalled();
});

test('changes 10 and 18, US3-AC2, AC5: Stop asks, spins, fails, retries, and says it stopped', async () => {
  (stopPlan as jest.Mock).mockReturnValue(plan(['Working: Write tests - Test Agent', 'Working: bash'], [1], true));
  let fail!: (e: Error) => void;
  (stopAgentWork as jest.Mock).mockReturnValueOnce(new Promise((_, reject) => (fail = reject))).mockResolvedValueOnce(undefined);
  await mount();
  await tap({kind: 'stop'});
  expect(hide).toHaveBeenCalled();
  expect(calls.onUncover).toHaveBeenCalled();
  expect(texts()).toEqual(
    expect.arrayContaining([
      'Stop all agent work?',
      'Working: Write tests - Test Agent',
      'Working: bash',
      'Terminal commands are interrupted. All extensions restart. Open agent sessions can close, and work that is not saved can be lost.',
    ]),
  );
  expect(stopAgentWork).not.toHaveBeenCalled();
  expectHouse(tree, 'Cancel'); // US4-AC2
  expectHouse(tree, 'Stop');
  await press('Stop');
  expect(texts()).toContain('Stopping');
  expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  await act(async () => fail(new Error('no')));
  expect(texts()).toEqual(expect.arrayContaining(['Could not stop', 'Try again', 'Cancel']));
  expect(said()).toEqual([]);
  await press('Try again');
  expect(said()).toEqual(['Agent work stopped']);
});

test.each([
  [plan(['Working: bash'], [1], false), 'The running command is interrupted. The terminal keeps its text.'],
  [plan(['Working: Fix login - Test Agent'], [], true), 'All extensions restart. Open agent sessions can close, and work that is not saved can be lost.'],
])('change 10 and US3-AC3: the warning fits what stops; Cancel stops nothing', async (what, warning) => {
  (stopPlan as jest.Mock).mockReturnValue(what);
  await mount();
  await tap({kind: 'stop'});
  expect(texts()).toContain(warning);
  await press('Cancel');
  expect(texts()).not.toContain('Stop all agent work?');
  expect(stopAgentWork).not.toHaveBeenCalled();
});

test('change 8: "Nothing is running" waits for the sessions to be known', async () => {
  (stopPlan as jest.Mock).mockReturnValue(plan([], [], false));
  await mount();
  await tap({kind: 'stop'});
  expect(texts()).not.toContain('Nothing is running.');
  await known();
  expect(texts()).toContain('Nothing is running.');
});

test('change 18, US4: the message after a kill has Close and Device Check', async () => {
  await mount([SESSION], true);
  expect(texts()).toContain('Android stopped BRcode while an agent was working.');
  expectHouse(tree, 'Close'); // US4-AC2
  expectHouse(tree, 'Device Check');
  await press('Close');
  expect(calls.onKilledClose).toHaveBeenCalledTimes(1);
  expect(calls.onDeviceCheck).not.toHaveBeenCalled();
  await press('Device Check');
  expect(calls.onDeviceCheck).toHaveBeenCalled();
});
