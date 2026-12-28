/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {AccessibilityInfo} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('../../host/extWebviews', () => ({listOpenViewWebviews: jest.fn(() => [{viewType: 'v', handle: 'view-1'}]), setWebviewOnScreen: jest.fn()}));
jest.mock('../../host/extensions', () => ({}));
jest.mock('../../host/commands', () => ({}));

import {setWebviewOnScreen} from '../../host/extWebviews';
import type {AgentSession} from '../agentSessions';
import {useSessionSignals} from '../shell/useSessionSignals';

const S = (id: string, signal?: AgentSession['signal'], kind: AgentSession['kind'] = 'panel'): AgentSession => ({key: `${kind}:${id}`, kind, id, title: id, extensionId: 'x', signal});
let calling: string[] = [];
function Probe(p: {sessions: AgentSession[]; view?: string | null; panel?: string | null}) {
  calling = useSessionSignals(p.sessions, p.view ?? null, p.panel ?? null).map(s => s.id);
  return null;
}

test('US3-AC2, AC5: only sessions off screen are counted, and each new word is said once', async () => {
  const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  let tree!: ReactTestRenderer.ReactTestRenderer;
  const both = [S('Fix login', 'waiting'), S('Write tests', 'finished')];
  await ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<Probe sessions={both} />);
  });
  expect(calling).toEqual(['Fix login', 'Write tests']);
  await ReactTestRenderer.act(() => tree.update(<Probe sessions={[...both]} />));
  expect(say.mock.calls.map(c => c[0])).toEqual(['Fix login, waiting for you', 'Write tests, finished']);
  await ReactTestRenderer.act(() => tree.update(<Probe sessions={both} panel="Fix login" />));
  expect(calling).toEqual(['Write tests']);
  expect(setWebviewOnScreen).toHaveBeenLastCalledWith('Fix login');
  await ReactTestRenderer.act(() => tree.update(<Probe sessions={[S('v', 'activity', 'view')]} view="v" />));
  expect(calling).toEqual([]);
  expect(setWebviewOnScreen).toHaveBeenLastCalledWith('view-1');
  expect(say).toHaveBeenCalledTimes(2);
});
