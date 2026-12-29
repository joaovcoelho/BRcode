/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {inAllowedFolder} from '../../core/files';
import {documentation, guideText, homeSkills, registerAgentGuide} from '../agentGuide';
import {BRCODE_VERSION} from '../version';

const mockWrite = jest.fn(async () => {});
jest.mock('../../../specs/NativeBRCoreApp', () => ({__esModule: true, default: {appDirs: () => ({appRoot: '/data/files'})}}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({__esModule: true, default: {posixWriteTextAtomic: (...args: unknown[]) => (mockWrite as jest.Mock)(...args)}}));
jest.mock('../app', () => ({capabilities: jest.fn(() => ({loader: true}))}));
jest.mock('../messages', () => ({showMessage: jest.fn(async () => undefined)}));
jest.mock('../extHost', () => ({invokeMainThread: jest.fn(), onExtHostReady: jest.fn()}));

const {capabilities} = jest.requireMock('../app');
const {showMessage} = jest.requireMock('../messages');
const {invokeMainThread, onExtHostReady} = jest.requireMock('../extHost');
const SKILL = '/data/files/home/.agents/skills/brcode/SKILL.md';
const settle = () => new Promise(resolve => setImmediate(resolve));
const actions = () => invokeMainThread.mock.calls.map((c: [string, {action: string}]) => c[1].action);

beforeEach(() => {
  jest.clearAllMocks();
  invokeMainThread.mockResolvedValue({state: 'installed', file: SKILL});
});

test('the text names the version and the edition of this app', () => {
  expect(guideText()).toContain(`BRcode ${BRCODE_VERSION}, full edition`);
  capabilities.mockReturnValueOnce({loader: false});
  expect(guideText()).toContain(`BRcode ${BRCODE_VERSION}, Play Store edition`);
});

test('the guide is set up when the extension host is ready, and only skills and the guide become editable', async () => {
  registerAgentGuide();
  expect(invokeMainThread).not.toHaveBeenCalled();
  onExtHostReady.mock.calls[0][0]();
  await settle();
  expect(actions()).toEqual(['setup']);
  expect(showMessage).not.toHaveBeenCalled();
  expect(inAllowedFolder(`file://${SKILL}`)).toBe(true);
  expect(inAllowedFolder('file:///data/files/home/.bashrc')).toBe(false);
  expect(inAllowedFolder('file:///data/files/home/.agents/skills/../../.bashrc')).toBe(false);
});

test.each([
  [0, ['setup']],
  [1, ['setup', 'install']],
  [undefined, ['setup']],
])('an edited guide with a newer text asks once; answer %s (US1-AC4, AC5)', async (answer, expected) => {
  invokeMainThread.mockResolvedValueOnce({state: 'edited', file: SKILL, newer: true});
  showMessage.mockResolvedValueOnce(answer);
  registerAgentGuide();
  onExtHostReady.mock.calls[0][0]();
  await settle();
  expect(showMessage).toHaveBeenCalledTimes(1);
  expect(showMessage.mock.calls[0][0]).toMatchObject({message: 'You changed the BRcode guide, so BRcode did not update it.', items: [{title: 'Keep mine'}, {title: 'Use new guide'}]});
  expect(actions()).toEqual(expected);
});

test('Documentation opens what agents read, edited or not (US2-AC1)', async () => {
  await expect(documentation()).resolves.toBe(`file://${SKILL}`);
  expect(mockWrite).not.toHaveBeenCalled();
});

test('a deleted guide opens from the app, and one tap installs it for agents (US2-AC3)', async () => {
  invokeMainThread.mockResolvedValueOnce({state: 'missing', file: SKILL});
  showMessage.mockResolvedValueOnce(1);
  await expect(documentation()).resolves.toBe('file:///data/files/guide/GUIDE.md');
  await settle();
  expect(mockWrite).toHaveBeenCalledWith('/data/files/guide/GUIDE.md', guideText());
  expect(showMessage.mock.calls[0][0]).toMatchObject({message: 'Agents cannot find this guide.', items: [{title: 'Install for agents'}]});
  expect(actions()).toEqual(['status', 'install']);
});

test("the user's own skill with the name leaves the app's guide readable, with no offer (US1-AC3)", async () => {
  invokeMainThread.mockResolvedValueOnce({state: 'foreign', file: SKILL});
  await expect(documentation()).resolves.toBe('file:///data/files/guide/GUIDE.md');
  expect(showMessage).not.toHaveBeenCalled();
});

test('with the extension host down the guide still opens, and no home skills are listed', async () => {
  invokeMainThread.mockRejectedValue(new Error('no sidecar'));
  await expect(documentation()).resolves.toBe('file:///data/files/guide/GUIDE.md');
  expect(showMessage).not.toHaveBeenCalled();
  await expect(homeSkills()).resolves.toEqual([]);
});
