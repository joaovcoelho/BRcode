/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

// US1: what the Google Play edition says before an install, and that the full edition says nothing.

import {expectHouse} from '../testing/expectHouse';
import {Alert, Text} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';

jest.mock('react-native-webview', () => ({WebView: () => null}));

let mockLoader = false;
const mockNative = new Set<string>();
jest.mock('../../host/app', () => ({capabilities: () => ({loader: mockLoader}), openExternal: jest.fn(async () => {})}));
jest.mock('../../host/extensions', () => ({
  ...jest.requireActual('../../host/extensions'),
  needsNative: (id: string) => !mockLoader && (id.toLowerCase() === 'google.google-antigravity' || mockNative.has(id)),
}));

import {openExternal} from '../../host/app';
import {ExtensionDetail} from '../ExtensionDetail';
import {confirmCode} from '../ExtensionsView';

const NEEDS = 'Needs a native program, which the Google Play edition cannot run. The parts that use that program will not work.';
const PROBABLY = 'Probably needs a native program, which the Google Play edition cannot run.';

function page(id: string, over: {platformOnly?: boolean; installedVersion?: string} = {}) {
  const detail = {id, name: id, publisher: 'p', version: '1', description: '', downloads: 0, reviews: 0, verified: true, license: 'MIT', readme: '', platformOnly: over.platformOnly};
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<ExtensionDetail detail={detail} installedVersion={over.installedVersion} onBack={jest.fn()} onInstall={jest.fn()} onUninstall={jest.fn()} />);
  });
  const texts = tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
  return {tree, texts};
}

beforeEach(() => {
  mockLoader = false;
  mockNative.clear();
});

test('a known extension says it needs a native program; only Antigravity offers its app (US1-AC1)', () => {
  const {tree, texts} = page('Google.google-antigravity');
  expect(texts).toContain(NEEDS);
  const button = tree.root.findByProps({accessibilityLabel: 'Get Antigravity app'});
  expectHouse(tree, 'Get Antigravity app'); // US4-AC2
  expectHouse(tree, 'Install Google.google-antigravity');
  ReactTestRenderer.act(() => button.props.onPress());
  expect(openExternal).toHaveBeenCalledWith('https://play.google.com/store/apps/details?id=com.google.android.apps.antigravity');
  expect(tree.root.findByProps({testID: 'extension-detail-action'}).props.disabled).toBe(false);
  mockNative.add('a.claude');
  expect(page('a.claude').texts).not.toContain('Get Antigravity app');
});

test('platform builds only: "Probably", and nothing once installed without native code (US1-AC2, AC4)', () => {
  expect(page('a.b', {platformOnly: true}).texts).toContain(PROBABLY);
  expect(page('a.b').texts.join()).not.toContain('native program');
  expect(page('a.b', {platformOnly: true, installedVersion: '1'}).texts.join()).not.toContain('native program');
});

test('the install question says it first (US1-AC3, AC4)', () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const ext = {id: 'a.b', version: '1', name: 'Claude', enablement: 'enabled' as const, location: ''};
  void confirmCode({...ext, needsNative: true}, false);
  void confirmCode(ext);
  expect(String(alert.mock.calls[0][1]).split('\n\n')[0]).toBe(NEEDS);
  expect(String(alert.mock.calls[1][1])).not.toContain('native program');
  alert.mockRestore();
});

test('the full edition shows none of it (FR-11)', () => {
  mockLoader = true;
  expect(page('Google.google-antigravity').texts.join()).not.toContain('native program');
});
