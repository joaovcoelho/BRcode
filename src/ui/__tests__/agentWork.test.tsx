/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockNative = {setAgentWork: jest.fn(), takeNotificationAction: jest.fn((): string | null => null), lastExit: jest.fn((): string | null => null)};
const mockStore = new Map<string, unknown>();
const mockSettings = new Map<string, unknown>();
const mockConfig = new Set<() => void>();
const mockStatus = new Set<(s: {state: string}) => void>();
const mockTerminals = new Set<(e: unknown) => void>();
const mockEntry = {id: 1, name: 'bash', screen: {command: true}};

jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: mockNative}));
jest.mock('../../host/configuration', () => ({
  getConfiguration: (key: string) => mockSettings.get(key),
  onConfigurationChange: (fn: () => void) => (mockConfig.add(fn), () => mockConfig.delete(fn)),
  storageGet: (key: string) => mockStore.get(key) ?? null,
  storageSet: jest.fn(async (key: string, value: unknown) => void mockStore.set(key, value)),
  updateConfiguration: jest.fn(async () => {}),
}));
jest.mock('../../host/extHost', () => ({
  invokeMainThread: jest.fn(async () => null),
  onExtHostStatus: (fn: (s: {state: string}) => void) => (mockStatus.add(fn), () => mockStatus.delete(fn)),
  restartExtHost: jest.fn(),
  getExtHostStatus: jest.fn(() => ({state: 'starting'})),
}));
jest.mock('../../host/extensions', () => ({listExtensions: () => []}));
jest.mock('../../core/workspace', () => ({getPublishedIdentity: () => null}));
jest.mock('../../host/terminals', () => ({
  subscribe: (fn: (e: unknown) => void) => (mockTerminals.add(fn), () => mockTerminals.delete(fn)),
  get: () => mockEntry,
  write: jest.fn(async () => {}),
}));

import {AppState, DeviceEventEmitter, PermissionsAndroid, Platform} from 'react-native';
import {invokeMainThread, restartExtHost} from '../../host/extHost';
import {handleWebviewEvent, markPageTouched, postToExtWebview, reportPanelStates, resetExtWebviews, setPagesInFront, setWebviewOnScreen} from '../../host/extWebviews';
import * as terminals from '../../host/terminals';
import {useAgentStates} from '../agentStates';
import {updateConfiguration} from '../../host/configuration';
import {
  onNotificationAction,
  resetAgentWork,
  setAgentContext,
  startAgentWork,
  startsOnSession,
  stopAgentWork,
  stopPlan,
  takeStoppedNotice,
  whenSessionsKnown,
} from '../agentWork';

const context = {
  agents: [{id: 'brcode.test-agent', name: 'Test Agent'}],
  sessions: [{key: 'panel:p1', kind: 'panel' as const, id: 'p1', title: 'Fix login', extensionId: 'brcode.test-agent'}],
  shownKey: 'panel:p1',
};
const works = () => mockNative.setAgentWork.mock.calls.map(c => JSON.parse(c[0]));
const last = () => works().at(-1);
let appState: (state: string) => void;
const ask = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('denied');

const userActs = () => {
  markPageTouched('p1');
  void postToExtWebview('p1', {type: 'work'});
};
const agentSays = () => handleWebviewEvent({type: 'webviewMessage', handle: 'p1', message: '{}'});
const icon = (name: string) => handleWebviewEvent({type: 'webviewIcon', handle: 'p1', icon: `/x/${name}.svg`});

beforeEach(() => {
  jest.useFakeTimers({now: 1_000_000});
  jest.clearAllMocks();
  mockStore.clear();
  mockSettings.clear();
  Object.defineProperty(Platform, 'Version', {get: () => 34, configurable: true});
  Platform.OS = 'android';
  Object.defineProperty(AppState, 'currentState', {value: 'active', configurable: true});
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, fn) => {
    appState = fn as never;
    return {remove: () => {}} as never;
  });
  setPagesInFront(true);
  resetExtWebviews();
  resetAgentWork();
  handleWebviewEvent({type: 'webviewPanelCreate', handle: 'p1', viewType: 't', extensionId: 'brcode.test-agent'});
  startAgentWork();
  setAgentContext(context);
  setWebviewOnScreen('p1');
  reportPanelStates('p1');
});

afterEach(() => {
  resetAgentWork();
  jest.useRealTimers();
});

test('nothing is sent while there was never any agent work', () => {
  agentSays();
  appState('background');
  mockStatus.forEach(fn => fn({state: 'crashed'}));
  expect(mockNative.setAgentWork).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
});

test('a message the page sends by itself is not the user acting', () => {
  void postToExtWebview('p1', {type: 'ready'});
  agentSays();
  expect(mockNative.setAgentWork).not.toHaveBeenCalled();
});

test('FR-2, FR-8: an act and news mean working; sent at once, then at most every 15 s; permission asked once', () => {
  userActs();
  agentSays();
  expect(last().lines).toEqual([{key: 'panel:p1', agent: 'Test Agent', title: 'Fix login', state: 'working', workedAt: 1_000_000, progress: false}]);
  for (let i = 0; i < 14; i++) {
    jest.advanceTimersByTime(1000);
    agentSays();
  }
  expect(works()).toHaveLength(1);
  jest.advanceTimersByTime(1000);
  agentSays();
  expect(works()).toHaveLength(2);
  expect(ask).toHaveBeenCalledTimes(1);
  icon('done');
  expect(last().lines).toEqual([]);
});

test('FR-7: away, the page is told it is hidden, so "done" alerts; on return it is visible again and the alert goes', () => {
  userActs();
  agentSays();
  appState('background');
  const invoke = invokeMainThread as jest.Mock;
  expect(invoke).toHaveBeenLastCalledWith('webviewPanelViewStates', {states: {p1: {active: false, visible: false}}});
  icon('done');
  expect(last().alerts).toEqual([{key: 'panel:p1', agent: 'Test Agent', title: 'Fix login', state: 'finished'}]);
  appState('active');
  expect(invoke).toHaveBeenLastCalledWith('webviewPanelViewStates', {states: {p1: {active: true, visible: true}}});
  expect(last().alerts).toEqual([]);
});

test('FR-4: the keep-awake setting applies while a task runs', () => {
  userActs();
  agentSays();
  expect(last().keepAwake).toBe('whenPluggedIn');
  mockSettings.set('sessions.keepAwakeWhileWorking', 'always');
  mockConfig.forEach(fn => fn());
  expect(last().keepAwake).toBe('always');
});

test('US1-AC4: a crashed host releases now', () => {
  userActs();
  agentSays();
  mockStatus.forEach(fn => fn({state: 'crashed'}));
  expect(last()).toMatchObject({lines: [], alerts: [], releaseNow: true});
});

test('US3: stop interrupts working terminals and restarts the host; a failed restart rejects, then a retry succeeds', async () => {
  userActs();
  agentSays();
  mockTerminals.forEach(fn => fn({type: 'output', id: 1}));
  const plan = stopPlan();
  expect(plan).toEqual({lines: ['Working: Fix login - Test Agent', 'Working: bash'], terminalIds: [1], restart: true});
  (restartExtHost as jest.Mock).mockResolvedValueOnce({state: 'crashed'});
  await expect(stopAgentWork(plan)).rejects.toThrow();
  expect(last().lines).toHaveLength(2);
  (restartExtHost as jest.Mock).mockResolvedValueOnce({state: 'ready'});
  await stopAgentWork(plan);
  expect(terminals.write).toHaveBeenCalledWith(1, '\x03');
  expect(last()).toMatchObject({lines: [], releaseNow: true});
});

test('US4: the record of running work gives the message once', () => {
  userActs();
  agentSays();
  mockNative.lastExit.mockReturnValue(JSON.stringify({reason: 'signaled', at: Date.now() + 5000}));
  expect(takeStoppedNotice()).toBe(true);
  expect(takeStoppedNotice()).toBe(false);
});

test('a lone NUL from a terminal with a view keeps a running command working', () => {
  const output = () => mockTerminals.forEach(fn => fn({type: 'output', id: 1}));
  output();
  jest.setSystemTime(Date.now() + 60_000);
  output();
  expect(last().lines).toEqual([{key: 'terminal:1', agent: '', title: 'bash', state: 'working', workedAt: 1_060_000, progress: false}]);
});

const tapped = (action: object) => {
  mockNative.takeNotificationAction.mockReturnValueOnce(JSON.stringify(action));
  DeviceEventEmitter.emit('brcodeNotificationAction');
};

test.each([
  ['onlyWhileCharging', 'whenPluggedIn'],
  ['keepAwakeOnBattery', 'always'],
])('change 12: %s writes the setting with no screen there', (kind, value) => {
  tapped({kind});
  expect(updateConfiguration).toHaveBeenCalledWith('sessions.keepAwakeWhileWorking', value, 'user');
});

test('an action taken with no screen waits for it; change 17 says its toast on return', () => {
  appState('background');
  tapped({kind: 'keepAwakeOnBattery'});
  tapped({kind: 'openSession', key: 'panel:p1'});
  const screen = jest.fn();
  onNotificationAction(screen);
  expect(screen.mock.calls).toEqual([[{kind: 'openSession', key: 'panel:p1'}]]);
  appState('active');
  expect(screen).toHaveBeenLastCalledWith({kind: 'toast', text: 'Keeps awake on battery. Change it in Settings.'});
});

test('change 16: a refusal says one toast', async () => {
  const screen = jest.fn();
  onNotificationAction(screen);
  userActs();
  agentSays();
  await Promise.resolve();
  await Promise.resolve();
  expect(screen.mock.calls).toEqual([[{kind: 'toast', text: 'No alerts. See Device Check.'}]]);
});

test('change 11: a session disposed with no screen leaves no line', () => {
  userActs();
  agentSays();
  expect(useAgentStates.getState().states).toEqual({'panel:p1': 'working'});
  handleWebviewEvent({type: 'webviewPanelDispose', handle: 'p1'});
  expect(last().lines).toEqual([]);
});

test('change 8: sessions are known when the host is ready, or after 10 s', async () => {
  const done = jest.fn();
  void whenSessionsKnown().then(done);
  await jest.advanceTimersByTimeAsync(9_999);
  expect(done).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(done).toHaveBeenCalled();
});

test('one ask in total: the first terminal opened asks, and later work does not', () => {
  mockTerminals.forEach(fn => fn({type: 'open', id: 1}));
  mockTerminals.forEach(fn => fn({type: 'open', id: 2}));
  userActs();
  agentSays();
  expect(ask).toHaveBeenCalledTimes(1);
});

test('change 8, cold start: an action that opens a session is known before the screen, and is kept for it', () => {
  mockNative.takeNotificationAction.mockReturnValueOnce(JSON.stringify({kind: 'openSession', key: 'panel:p1'}));
  expect(startsOnSession()).toBe(true);
  const screen = jest.fn();
  onNotificationAction(screen);
  expect(screen.mock.calls).toEqual([[{kind: 'openSession', key: 'panel:p1'}]]);
});

test('a start with no such action covers nothing', () => {
  expect(startsOnSession()).toBe(false);
});
