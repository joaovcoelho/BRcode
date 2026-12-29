/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import type {ExtensionDTO} from '../../host/extensions';
import type {InstallStep} from '../../host/marketplace';
import {installInLane, useExtensionInstalls} from '../../services/extensionInstalls';
import {InstallLanes} from '../InstallLanes';

jest.mock('../../host/marketplace', () => ({installFromMarketplace: jest.fn()}));
const market = jest.requireMock('../../host/marketplace') as {installFromMarketplace: jest.Mock};

const MB = 1048576;
const act = ReactTestRenderer.act;
type Ask = (ext: ExtensionDTO, verified: boolean) => Promise<boolean>;
type Job = {step: (s: InstallStep) => void; ask: Ask; finish: (version: string) => void; fail: (err: Error) => void};
const jobs: Record<string, Job> = {};
const NAMES: Record<string, string> = {prettier: 'Prettier', eslint: 'ESLint', lens: 'Error Lens'};

beforeEach(() => {
  useExtensionInstalls.setState({lanes: []});
  market.installFromMarketplace.mockReset().mockImplementation(
    (id: string, ask: Ask, step: Job['step']) =>
      new Promise((resolve, reject) => {
        jobs[id] = {step, ask, finish: version => resolve({id, name: NAMES[id], version}), fail: reject};
      }),
  );
});

const start = (id: string, ask: Ask = async () => true) => {
  let done!: Promise<unknown>;
  act(() => {
    done = installInLane({id, name: NAMES[id], updating: true}, ask);
  });
  return done;
};
const settle = (fn: () => void) => act(async () => fn());

let tree: ReactTestRenderer.ReactTestRenderer;
const render = (pageHeight = 1000) =>
  act(() => {
    tree = ReactTestRenderer.create(<InstallLanes pageHeight={pageHeight} />);
  });
afterEach(() => act(() => tree?.unmount()));
const hosts = (test: (props: Record<string, unknown>) => boolean) => tree.root.findAll(n => typeof n.type === 'string' && test(n.props));
const lanes = () => hosts(p => /^install-(?!lanes|bar)/.test(String(p.testID))).map(n => n.props.accessibilityLabel);
const bar = (id: string) => StyleSheet.flatten(hosts(p => p.testID === `install-bar-${id}`)[0].props.style).width;
const press = (label: string) => act(() => tree.root.findAll(n => n.props.accessibilityLabel === label && n.props.onPress)[0].props.onPress());

test('three updates give three lanes in order, and only the reporting one changes (US1-AC1)', async () => {
  render();
  ['prettier', 'eslint', 'lens'].forEach(id => void start(id));
  expect(lanes()).toEqual(['Prettier, Starting', 'ESLint, Starting', 'Error Lens, Starting']);
  await settle(() => jobs.eslint.step({kind: 'downloading', got: 3 * MB, total: 12 * MB}));
  expect(lanes()).toEqual(['Prettier, Starting', 'ESLint, Downloading 3.0 / 12.0 MB', 'Error Lens, Starting']);
  await settle(() => jobs.prettier.step({kind: 'downloading', got: 2 * MB, total: 4 * MB}));
  expect(lanes()[1]).toBe('ESLint, Downloading 3.0 / 12.0 MB');
  expect([bar('prettier'), bar('eslint')]).toEqual(['50%', '25%']);
});

test('a failed lane keeps its error while others finish, and a new try replaces it (US1-AC3)', async () => {
  render();
  ['prettier', 'eslint', 'lens'].forEach(id => void start(id));
  await settle(() => jobs.eslint.fail(new Error('offline or unreachable: timeout')));
  await settle(() => jobs.prettier.finish('12.4.0'));
  await settle(() => jobs.lens.finish('3.0.0'));
  expect(lanes()).toEqual(['Prettier, Updated to 12.4.0', 'ESLint, offline or unreachable: timeout', 'Error Lens, Updated to 3.0.0']);
  void start('eslint');
  expect(lanes()).toHaveLength(3);
  expect(lanes()[2]).toBe('ESLint, Starting');
});

test('the lanes outlive the page, and the same extension never installs twice at once (US1-AC4)', async () => {
  render();
  void start('prettier');
  act(() => tree.unmount());
  await settle(() => jobs.prettier.step({kind: 'installing'}));
  render();
  expect(lanes()).toEqual(['Prettier, Installing']);
  await expect(start('prettier')).resolves.toBeUndefined();
  expect(market.installFromMarketplace).toHaveBeenCalledTimes(1);
});

test('"Clear finished" leaves what runs; the card leaves with its last lane (US1-AC5)', async () => {
  render();
  ['prettier', 'eslint', 'lens'].forEach(id => void start(id));
  expect(hosts(p => p.accessibilityLabel === 'Clear finished')).toHaveLength(0);
  await settle(() => jobs.prettier.finish('12.4.0'));
  await settle(() => jobs.eslint.fail(new Error('no')));
  press('Clear finished');
  expect(lanes()).toEqual(['Error Lens, Starting']);
  await settle(() => jobs.lens.finish('3.0.0'));
  press('Clear finished');
  expect(tree.toJSON()).toBeNull();
});

test('questions come one at a time; Cancel removes its lane and brings the next question (US3-AC1, AC2)', async () => {
  render();
  const asked: string[] = [];
  const answers: Record<string, (yes: boolean) => void> = {};
  const ask: Ask = ext => new Promise(resolve => {
    asked.push(ext.id);
    answers[ext.id] = resolve;
  });
  ['prettier', 'lens'].forEach(id => void start(id, ask));
  await settle(() => {
    for (const id of ['prettier', 'lens']) {
      void jobs[id].ask({id} as ExtensionDTO, true).then(yes => (yes ? jobs[id].finish('2.0.0') : jobs[id].fail(Object.assign(new Error('install cancelled'), {code: 'Cancelled'}))));
    }
  });
  expect(asked).toEqual(['prettier']);
  expect(lanes()).toEqual(['Prettier, Waiting for your answer', 'Error Lens, Waiting for your answer']);
  await settle(() => answers.prettier(false));
  expect(asked).toEqual(['prettier', 'lens']);
  expect(lanes()).toEqual(['Error Lens, Waiting for your answer']);
  await settle(() => answers.lens(true));
  expect(lanes()).toEqual(['Error Lens, Updated to 2.0.0']);
});

test('at most three and a half lanes show, and the card takes at most half of a short page (US2-AC1, AC3)', () => {
  void start('prettier');
  const listHeight = () => StyleSheet.flatten(hosts(p => p.testID === 'install-lanes-list')[0].props.style).maxHeight;
  render(1000);
  expect(listHeight()).toBe(196);
  render(300);
  expect(listHeight()).toBe(300 / 2 - 48);
});
