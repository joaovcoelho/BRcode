/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../host/app', () => ({openExternal: jest.fn(), installUpdate: jest.fn(), capabilities: jest.fn()}));

let mockTheme: string | undefined;
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

import {expectHouse} from '../testing/expectHouse';
import {StyleSheet, Text} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {chromeTokens} from '../../host/themes';
import {useUpdateStore, type UpdateInfo} from '../../host/updates';
import {refreshChrome} from '../shell/useChrome';
import {UpdateDialog} from '../UpdateDialog';

const DARK_TOKENS = chromeTokens('Dark 2026');
const LIGHT_TOKENS = chromeTokens('Light 2026');

// The What's new notes render in a WebView.
const mockWebView = jest.fn((_props: {source: {html: string}}) => null);
jest.mock('react-native-webview', () => ({WebView: (p: {source: {html: string}}) => mockWebView(p)}));

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};

const update = (flavor: 'FULL' | 'PLAY'): UpdateInfo => ({
  version: '0.81',
  current: '0.80',
  body: '## Highlights\n\n- Faster',
  flavor,
  abi: 'arm64-v8a',
  asset: {url: 'https://x/a.apk', sha256Url: 'https://x/a.apk.sha256'},
});

function show(flavor: 'FULL' | 'PLAY') {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    useUpdateStore.setState({result: {kind: 'available', update: update(flavor)}, manual: true});
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <UpdateDialog autoReady />
      </SafeAreaProvider>,
    );
  });
  return tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
}

test('full flavor shows title, versions, rendered notes and Update', () => {
  const texts = show('FULL');
  expect(texts).toEqual(
    expect.arrayContaining(['There is a new version of BRcode', 'Current: v0.80', 'New \u2192 v0.81', "What's new", 'Update']),
  );
  expect(mockWebView.mock.calls.at(-1)?.[0].source.html).toContain('## Highlights');
  expect(texts).not.toContain('Open Play Store');
});

test('play flavor shows Open Play Store and no Update', () => {
  const texts = show('PLAY');
  expect(texts).toContain('Open Play Store');
  expect(texts).not.toContain('Update');
});

test('Update is disabled while the install runs, then the failure text shows', async () => {
  const {installUpdate} = require('../../host/app') as {installUpdate: jest.Mock};
  let fail!: (err: {code: string}) => void;
  installUpdate.mockReturnValue(new Promise((_, reject) => (fail = reject)));
  global.fetch = jest.fn(async () => ({status: 200, text: async () => 'abc  a.apk'})) as never;
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    useUpdateStore.setState({result: {kind: 'available', update: update('FULL')}, manual: true});
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <UpdateDialog autoReady />
      </SafeAreaProvider>,
    );
  });
  const button = () => tree.root.findByProps({accessibilityLabel: 'Update BRcode'});
  const texts = () => tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''));
  expectHouse(tree, 'Update BRcode'); // US4-AC2
  expectHouse(tree, 'Later');
  await ReactTestRenderer.act(async () => button().props.onPress());
  expect(button().props.disabled).toBe(true);
  expect(texts()).toContain('Downloading...');
  await ReactTestRenderer.act(async () => fail({code: 'INSTALL_FAILED'}));
  expect(button().props.disabled).toBe(false);
  expect(texts()).toContain('Android could not install the update.');
  expect(texts()).not.toContain('Downloading...');
});

test('an unconfirmed install shows the message and Update works again', async () => {
  const {installUpdate} = require('../../host/app') as {installUpdate: jest.Mock};
  installUpdate.mockRejectedValue({code: 'UNCONFIRMED'});
  global.fetch = jest.fn(async () => ({status: 200, text: async () => 'abc  a.apk'})) as never;
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    useUpdateStore.setState({result: {kind: 'available', update: update('FULL')}, manual: true});
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <UpdateDialog autoReady />
      </SafeAreaProvider>,
    );
  });
  const button = () => tree.root.findByProps({accessibilityLabel: 'Update BRcode'});
  await ReactTestRenderer.act(async () => button().props.onPress());
  expect(button().props.disabled).toBe(false);
  expect(tree.root.findAllByType(Text).map(t => [t.props.children].flat().join(''))).toContain(
    'Install not confirmed. Tap Update to try again.',
  );
});

test('in a light theme the card, headings, notes box and Update button use the light tokens', () => {
  mockTheme = 'Light 2026';
  ReactTestRenderer.act(() => refreshChrome());
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    useUpdateStore.setState({result: {kind: 'available', update: update('FULL')}, manual: true});
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <UpdateDialog autoReady />
      </SafeAreaProvider>,
    );
  });
  const color = (text: string) =>
    StyleSheet.flatten(tree.root.findAllByType(Text).find(t => t.props.children === text)?.props.style).color;
  const backgrounds = tree.root.findAll(n => !!n.props.style).map(n => StyleSheet.flatten(n.props.style)?.backgroundColor);
  expect(backgrounds).toContain(LIGHT_TOKENS.card);
  expect(backgrounds).toContain(LIGHT_TOKENS.bg);
  expect(backgrounds).toContain(LIGHT_TOKENS.primaryBg);
  expect(backgrounds).not.toContain(DARK_TOKENS.card);
  expect(color('There is a new version of BRcode')).toBe(LIGHT_TOKENS.fg);
  expect(color("What's new")).toBe(LIGHT_TOKENS.fg);
  expect(color('Later')).toBe(LIGHT_TOKENS.fgDim);
  mockTheme = undefined;
  ReactTestRenderer.act(() => refreshChrome());
});
