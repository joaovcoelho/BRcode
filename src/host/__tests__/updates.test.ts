/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../app', () => ({capabilities: jest.fn(), installUpdate: jest.fn(), openExternal: jest.fn(async () => {})}));
jest.mock('../../../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {appDirs: jest.fn(() => ({appRoot: '/app'}))},
}));
jest.mock('../../../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {posixReadText: jest.fn(async () => null)},
}));

// A fixed installed version: the fixture's newest release is v0.99.
jest.mock('../version', () => ({...jest.requireActual('../version'), BRCODE_VERSION: '0.96.0'}));

const mockSettings: {[key: string]: string} = {};
jest.mock('../configuration', () => ({getConfiguration: (key: string) => mockSettings[key]}));

import releases from './fixtures/releases.json';
import {capabilities, openExternal} from '../app';
import {BRCODE_VERSION} from '../version';
import {checkForUpdates, pickUpdate, useUpdateStore} from '../updates';

const caps = capabilities as jest.Mock;
const feed = (status: number, body: unknown = releases) =>
  (global.fetch = jest.fn(async () => ({status, text: async () => JSON.stringify(body)})) as never);

beforeEach(() => {
  caps.mockReturnValue({loader: true, abi: 'arm64-v8a'});
  useUpdateStore.setState({result: null, manual: false});
});

test('full flavor picks v0.99-FULL with its assets; tooling and drafts are ignored', async () => {
  feed(200);
  const result = await checkForUpdates({manual: false});
  expect(result).toMatchObject({kind: 'available', update: {version: '0.99', current: BRCODE_VERSION, flavor: 'FULL'}});
  expect(useUpdateStore.getState().result).toBe(result);
  const update = (result as {update: {asset: {url: string}}}).update;
  expect(update.asset.url).toMatch(/BRcode-v0\.99-FULL-arm64-v8a\.apk$/);
});

test('the play build asks GitHub nothing; a manual check opens its store page', async () => {
  caps.mockReturnValue({loader: false, abi: 'arm64-v8a'});
  feed(200);
  await checkForUpdates({manual: false});
  expect(openExternal).not.toHaveBeenCalled();
  await checkForUpdates({manual: true});
  expect(openExternal).toHaveBeenCalledWith('https://play.google.com/store/apps/details?id=com.brcode.app');
  expect(fetch).not.toHaveBeenCalled();
  expect(useUpdateStore.getState().result).toBeNull();
});

test('play flavor picks v0.99-PLAY', () => {
  expect(pickUpdate(releases as never, 'PLAY', 'arm64-v8a')).toMatchObject({version: '0.99', body: 'Play notes'});
});

test('same version is up to date; automatic check stays silent', async () => {
  feed(200, [{tag_name: `v${BRCODE_VERSION}-FULL`, draft: false, prerelease: false, body: '', assets: []}]);
  await expect(checkForUpdates({manual: false})).resolves.toEqual({kind: 'current'});
  expect(useUpdateStore.getState().result).toBeNull();
  await checkForUpdates({manual: true});
  expect(useUpdateStore.getState().result).toEqual({kind: 'current'});
});

test('update.mode manual turns off the check at the start, not the one in Settings', async () => {
  mockSettings['update.mode'] = 'manual';
  feed(200);
  await checkForUpdates({manual: false});
  expect(fetch).not.toHaveBeenCalled();
  await checkForUpdates({manual: true});
  expect(fetch).toHaveBeenCalled();
  delete mockSettings['update.mode'];
});

test('404 is a failure and does not throw', async () => {
  feed(404, {});
  await expect(checkForUpdates({manual: true})).resolves.toEqual({kind: 'failed'});
  expect(useUpdateStore.getState().result).toEqual({kind: 'failed'});
});

test('a missing asset for the abi keeps the update without a download', () => {
  expect(pickUpdate(releases as never, 'FULL', 'x86_64')).toMatchObject({version: '0.99', abi: 'x86_64', asset: undefined});
});

test('the body is capped at 20000 characters', () => {
  const long = [{tag_name: 'v0.99-PLAY', draft: false, prerelease: false, body: 'x'.repeat(30000), assets: []}];
  expect(pickUpdate(long, 'PLAY', 'arm64-v8a')?.body).toHaveLength(20000);
});

test('a phone on 0.96.0 is offered 1.0.0, not the higher minor of an older major', () => {
  const release = (tag: string) => ({tag_name: tag, draft: false, prerelease: false, body: '', assets: []});
  const list = ['v0.99-FULL', 'v1.0.0-FULL', 'v0.96.0-FULL'].map(release);
  expect(pickUpdate(list as never, 'FULL', 'arm64-v8a')).toMatchObject({version: '1.0', current: '0.96.0'});
});
