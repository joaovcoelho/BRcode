/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

const mockList = jest.fn();
const mockUrls: {[id: string]: string | undefined} = {};
const mockPick = jest.fn();
jest.mock('../app', () => ({openExternal: jest.fn(async () => {})}));
jest.mock('../extensions', () => ({listExtensions: () => mockList(), readIssueUrl: async (ext: {id: string}) => mockUrls[ext.id]}));
jest.mock('../updates', () => ({UPDATE_REPO: 'o/brcode'}));
jest.mock('../quickInput', () => ({
  quickPick: (args: {closed?: boolean; items?: {label: string}[]}, send: (id: number, e: unknown) => void) => {
    if (!args.closed) {
      mockPick(args.items!.map(i => i.label));
      send(1, {event: 'selection', handles: [0]});
      send(1, {event: 'accept'});
    }
  },
}));

import {openExternal} from '../app';
import {reportAiContent} from '../reportContent';

const ext = (id: string) => ({id, name: id, hasCode: true, enablement: 'enabled'});

beforeEach(() => jest.clearAllMocks());

test('with no extension to report to, BRcode issues open at once', async () => {
  mockList.mockReturnValue([ext('a.none')]);
  await reportAiContent();
  expect(mockPick).not.toHaveBeenCalled();
  expect(openExternal).toHaveBeenCalledWith('https://github.com/o/brcode/issues/new');
});

test('otherwise the user picks, and the issue opens in that repository', async () => {
  mockList.mockReturnValue([ext('a.agent')]);
  mockUrls['a.agent'] = 'https://github.com/a/agent/issues/new';
  await reportAiContent();
  expect(mockPick).toHaveBeenCalledWith(['a.agent', 'BRcode']);
  expect(openExternal).toHaveBeenCalledWith('https://github.com/a/agent/issues/new');
});
