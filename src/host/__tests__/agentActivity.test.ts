/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {createAgentActivity, rowText, shortAgentName, stateWord, stoppedDuringWork, type NotifyMode} from '../agentActivity';

const S = {key: 'panel:1', agent: 'Test Agent', title: 'Fix login'};

function setup(mode: NotifyMode = 'windowNotFocused', inFront = false) {
  const activity = createAgentActivity();
  activity.apply({at: 0, type: 'settings', settings: {keepAwake: 'always', onConfirmation: mode, onResponse: mode}});
  activity.apply({at: 0, type: 'front', inFront});
  activity.apply({at: 0, type: 'sessions', sessions: [S]});
  const icon = (at: number, said?: 'waiting' | 'finished', key = S.key) =>
    activity.apply({at, type: 'icon', key, icon: said ? `${said}-${at}.svg` : undefined, said});
  const send = (at: number, type: 'acted' | 'received' | 'opened') => activity.apply({at, type, key: S.key});
  const states = (now: number) => activity.work(now).lines.map(l => l.state);
  return {activity, icon, send, states};
}

test('FR-2: working needs the user act and news from the agent in the last 2 minutes', () => {
  const {send, states, activity} = setup();
  send(1000, 'received');
  expect(states(1000)).toEqual([]);
  send(2000, 'acted');
  expect(states(2000)).toEqual([]);
  send(3000, 'received');
  expect(activity.work(3000).lines).toEqual([{...S, state: 'working', workedAt: 3000, progress: false}]);
  expect(states(122_999)).toEqual(['working']);
  expect(states(123_000)).toEqual([]);
});

test('FR-2: progress works until it ends, without any message', () => {
  const {activity, states} = setup();
  activity.apply({at: 1000, type: 'progress', key: S.key, on: true});
  expect(activity.work(900_000).lines[0]).toMatchObject({state: 'working', workedAt: 900_000, progress: true});
  activity.apply({at: 900_001, type: 'progress', key: S.key, on: false});
  expect(states(900_001)).toEqual([]);
});

test('US1-AC3, FR-3: working, waiting, working, finished', () => {
  const {send, states, icon} = setup();
  send(1000, 'acted');
  send(2000, 'received');
  icon(3000, 'waiting');
  expect(states(3000)).toEqual(['waiting']);
  expect(states(10_000_000)).toEqual(['waiting']);
  icon(4000);
  send(5000, 'received');
  expect(states(5000)).toEqual(['working']);
  icon(6000, 'finished');
  send(7000, 'received');
  expect(states(7000)).toEqual([]);
  send(8000, 'acted');
  send(9000, 'received');
  expect(states(9000)).toEqual(['working']);
});

test('FR-3: silence never says waiting or finished', () => {
  const {activity, send} = setup();
  send(1000, 'acted');
  send(2000, 'received');
  expect(activity.work(1_000_000)).toMatchObject({lines: [], alerts: []});
});

test.each<[NotifyMode, boolean, number]>([
  ['off', false, 0],
  ['off', true, 0],
  ['windowNotFocused', false, 1],
  ['windowNotFocused', true, 0],
  ['always', false, 1],
  ['always', true, 1],
])('US2-AC3: %s with BRcode in front %s gives %d alert, for both settings', (mode, inFront, count) => {
  for (const said of ['waiting', 'finished'] as const) {
    const {activity, icon} = setup(mode, inFront);
    icon(1000, said);
    expect(activity.work(1000).alerts).toHaveLength(count);
  }
});

test('the two settings are separate', () => {
  const {activity, icon} = setup();
  activity.apply({at: 0, type: 'settings', settings: {keepAwake: 'never', onConfirmation: 'off', onResponse: 'always'}});
  icon(1, 'waiting');
  expect(activity.work(1)).toMatchObject({keepAwake: 'never', alerts: []});
  icon(2, 'finished');
  expect(activity.work(2).alerts).toEqual([{...S, state: 'finished'}]);
});

test('FR-6: one alert per session and state, removed when no longer true or opened', () => {
  const {activity, icon, send} = setup();
  icon(1, 'waiting');
  activity.apply({at: 2, type: 'question', key: S.key, asked: true});
  expect(activity.work(2).alerts).toEqual([{...S, state: 'waiting'}]);
  send(3, 'opened');
  activity.apply({at: 4, type: 'question', key: S.key, asked: false});
  expect(activity.work(4).alerts).toEqual([]); // still waiting by its icon: not posted again
  icon(5);
  icon(6, 'waiting');
  expect(activity.work(6).alerts).toHaveLength(1);
  icon(7);
  expect(activity.work(7).alerts).toEqual([]);
});

test('a finish seen in front posts nothing later', () => {
  const {activity, icon} = setup('windowNotFocused', true);
  icon(1, 'finished');
  activity.apply({at: 2, type: 'front', inFront: false});
  expect(activity.work(2).alerts).toEqual([]);
});

test('a closed session and a gone host leave nothing of the extensions; terminals stay', () => {
  const {activity, icon} = setup();
  icon(1, 'waiting');
  activity.apply({at: 2, type: 'terminal', key: 'terminal:1', title: 'bash', busy: true});
  activity.apply({at: 3, type: 'hostGone'});
  expect(activity.work(3)).toMatchObject({lines: [{key: 'terminal:1', agent: '', title: 'bash'}], alerts: []});
  activity.apply({at: 4, type: 'sessions', sessions: [S]});
  activity.apply({at: 5, type: 'sessions', sessions: []});
  expect(activity.work(5).alerts).toEqual([]);
});

test('FR-16: a terminal works for 2 minutes after its last line, or until the command ends', () => {
  const {activity} = setup();
  const terminal = (at: number, busy: boolean) => activity.apply({at, type: 'terminal', key: 'terminal:1', title: 'bash', busy});
  terminal(1000, true);
  expect(activity.work(120_999).lines).toHaveLength(1);
  expect(activity.work(121_000).lines).toEqual([]);
  terminal(130_000, true);
  terminal(131_000, false);
  expect(activity.work(131_000).lines).toEqual([]);
});

test('waiting sessions come first', () => {
  const {activity, icon, send} = setup();
  activity.apply({at: 0, type: 'sessions', sessions: [S, {...S, key: 'panel:2', title: 'Write tests'}]});
  send(1, 'acted');
  send(2, 'received');
  icon(3, 'waiting', 'panel:2');
  expect(activity.work(3).lines.map(l => l.title)).toEqual(['Write tests', 'Fix login']);
});

test.each([
  ['lowMemory', true],
  ['signaled', true],
  ['excessiveResource', true],
  ['other', false],
  ['userRequested', false],
  ['userStopped', false],
  ['packageUpdated', false],
  ['crash', false],
  ['anr', false],
])('US4: exit reason %s shows the message: %s', (reason, shown) => {
  expect(stoppedDuringWork({reason, at: 1000}, {at: 900, progress: false})).toBe(shown);
});

test('US4: no message without work at the time of the kill', () => {
  const exit = (at: number) => ({reason: 'signaled', at});
  expect(stoppedDuringWork(exit(1000), null)).toBe(false);
  expect(stoppedDuringWork(null, {at: 1, progress: false})).toBe(false);
  expect(stoppedDuringWork(exit(500_000), {at: 1000, progress: false})).toBe(false);
  expect(stoppedDuringWork(exit(500_000), {at: 1000, progress: true})).toBe(true);
  expect(stoppedDuringWork(exit(1000), {at: 500_000, progress: true})).toBe(false); // an older exit
});

test.each([
  ['Claude Code for VS Code', 'Claude Code'],
  ['Codex \u2013 OpenAI\u2019s coding agent', 'Codex'],
  ['Kilo Code: AI Coding Agent', 'Kilo Code'],
  ['Google Antigravity - Agent', 'Google Antigravity'],
  ['Test Agent', 'Test Agent'],
])('change 4: %s is %s', (name, short) => expect(shortAgentName(name)).toBe(short));

test('change 3 rows: state first, the agent left out when title and agent contain one another', () => {
  expect(rowText({agent: 'Test Agent', title: 'Fix login', state: 'waiting'})).toBe('Waiting for you: Fix login - Test Agent');
  expect(rowText({agent: 'Claude Code', title: 'claude code 2', state: 'working'})).toBe('Working: claude code 2');
  expect(rowText({agent: '', title: 'bash', state: 'working'})).toBe('Working: bash');
});

test('change 9: waiting, then working, then finished, then new activity', () => {
  expect(stateWord('working', 'waiting')).toBe('Waiting for you');
  expect(stateWord('waiting', 'finished')).toBe('Waiting for you');
  expect(stateWord('working', 'finished')).toBe('Working');
  expect(stateWord(undefined, 'finished')).toBe('Finished');
  expect(stateWord(undefined, 'activity')).toBe('New activity');
  expect(stateWord(undefined, undefined)).toBe('');
});
