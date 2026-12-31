/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {expectHouse} from '../testing/expectHouse';
import ReactTestRenderer from 'react-test-renderer';

const mockContext: Record<string, unknown> = {};
let mockContextListener = () => {};
jest.mock('../../host/commands', () => ({
  executeCommand: jest.fn(async () => {}),
  getContext: (key: string) => mockContext[key] ?? null,
  subscribeContext: (fn: () => void) => {
    mockContextListener = fn;
    return () => {};
  },
}));
jest.mock('../../host/configuration', () => ({getConfiguration: () => null, onConfigurationChange: () => () => {}}));
jest.mock('../../host/extensions', () => ({listExtensions: () => [{id: 'pub.agent', enablement: 'enabled'}, {id: 'pub.off', enablement: 'disabled'}], readTitleActions: jest.fn()}));

import {executeCommand} from '../../host/commands';
import {readTitleActions} from '../../host/extensions';
import {DiffActions, actionsFor, shortLabels} from '../DiffActions';

const URI = 'agentfs:/w/app.js';
const pending = 'agent.pending && resourceScheme == agentfs';
const ACCEPT = {command: 'agent.accept', title: 'Agent: Accept Proposed Changes', when: pending};
const REJECT = {command: 'agent.reject', title: 'Agent: Reject Proposed Changes', when: pending};
const OPEN = {command: 'agent.open', title: 'Agent: Open', when: '!config.agent.useTerminal'};
const ALWAYS = {command: 'agent.show', title: 'Show'};
const ODD = {command: 'agent.odd', title: 'Odd', when: 'resource in agent.files'};

let root: ReactTestRenderer.ReactTestRenderer;
const mount = async (uri = URI) => {
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(<DiffActions uri={uri} />);
  });
};
const setPending = (on: boolean) =>
  ReactTestRenderer.act(async () => {
    mockContext['agent.pending'] = on;
    mockContextListener();
  });
const buttons = () => root.root.findAll(n => typeof n.type === 'string' && String(n.props.testID).startsWith('diff-action-'));

beforeEach(() => {
  jest.clearAllMocks();
  mockContext['agent.pending'] = true;
  (readTitleActions as jest.Mock).mockResolvedValue([ACCEPT, REJECT, OPEN, ALWAYS, ODD]);
});

test('FR-15: only the buttons that belong to this comparison are offered', () => {
  expect(actionsFor([ACCEPT, REJECT, OPEN, ALWAYS, ODD, ACCEPT], URI)).toEqual([ACCEPT, REJECT]);
  expect(actionsFor([ACCEPT, REJECT], 'file:///w/app.js')).toEqual([]);
  expect(actionsFor([{command: 'tool.swap', title: 'Swap Sides', when: 'isInDiffEditor'}], URI)).toEqual([]);
  mockContext['agent.pending'] = false;
  expect(actionsFor([ACCEPT, REJECT], URI)).toEqual([]);
});

test('labels are short when they stay distinct', () => {
  expect(shortLabels([ACCEPT, REJECT])).toEqual(['Accept', 'Reject']);
  expect(shortLabels([ACCEPT])).toEqual(['Accept Proposed Changes']);
  expect(shortLabels([ACCEPT, {command: 'x', title: 'Accept All'}])).toEqual(['Accept Proposed Changes', 'Accept All']);
});

test('US5-AC2, US5-AC3: each button runs its command, and reads its full title aloud', async () => {
  await mount();
  expect(readTitleActions).toHaveBeenCalledTimes(1);
  expectHouse(root, ACCEPT.title); // US4-AC2
  expectHouse(root, REJECT.title);
  expect(buttons().map(b => b.props.accessibilityLabel)).toEqual([ACCEPT.title, REJECT.title]);
  for (const command of ['agent.accept', 'agent.reject']) {
    await ReactTestRenderer.act(async () => root.root.findAll(n => n.props.testID === `diff-action-${command}` && n.props.onPress)[0].props.onPress());
    expect(executeCommand).toHaveBeenLastCalledWith(command);
  }
});

test('US5-AC6: the buttons leave when the extension says nothing is pending', async () => {
  await mount();
  expect(buttons()).toHaveLength(2);
  await setPending(false);
  expect(buttons()).toHaveLength(0);
});
