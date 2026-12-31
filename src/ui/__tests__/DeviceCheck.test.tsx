/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../host/app', () => ({
  deviceCheck: () => [
    {id: 'battery', title: 'Battery is limited', detail: 'Allow background use.', fix: 'battery', blocking: true},
  ],
  openDeviceSetting: jest.fn(),
}));
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  storageGet: () => null,
  storageSet: jest.fn(),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? 'Light 2026' : undefined;
  },
}));

import {expectHouse} from '../testing/expectHouse';
import {StyleSheet, Text} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {chromeTokens} from '../../host/themes';
import {DeviceCheck} from '../DeviceCheck';
import {refreshChrome} from '../shell/useChrome';

const DARK_TOKENS = chromeTokens('Dark 2026');
const LIGHT_TOKENS = chromeTokens('Light 2026');

const METRICS = {frame: {x: 0, y: 0, width: 400, height: 800}, insets: {top: 0, left: 0, right: 0, bottom: 0}};

test('in a light theme the card, title, detail and button use the light tokens', () => {
  ReactTestRenderer.act(() => refreshChrome());
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={METRICS}>
        <DeviceCheck forceOpen onClose={() => {}} />
      </SafeAreaProvider>,
    );
  });
  const color = (text: string) =>
    StyleSheet.flatten(tree.root.findAllByType(Text).find(t => t.props.children === text)?.props.style).color;
  const backgrounds = tree.root.findAll(n => !!n.props.style).map(n => StyleSheet.flatten(n.props.style)?.backgroundColor);
  expect(backgrounds).toContain(LIGHT_TOKENS.card);
  expect(backgrounds).toContain(LIGHT_TOKENS.buttonBg);
  expect(backgrounds).not.toContain(DARK_TOKENS.card);
  expect(color('Battery is limited')).toBe(LIGHT_TOKENS.fg);
  expect(color('Allow background use.')).toBe(LIGHT_TOKENS.fgDim);
  // US4-AC2
  ['Fix: Battery is limited', 'Do not show Device Check again', 'Close Device Check'].forEach(label => expectHouse(tree, label));
});

test('change 13: while another start card is up it does not open by itself', () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  const at = (hold: boolean) => (
    <SafeAreaProvider initialMetrics={METRICS}>
      <DeviceCheck forceOpen={false} hold={hold} onClose={() => {}} />
    </SafeAreaProvider>
  );
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(at(true));
  });
  const titles = () => tree.root.findAllByType(Text).map(t => t.props.children);
  expect(titles()).not.toContain('Device Check');
  ReactTestRenderer.act(() => tree.update(at(false)));
  expect(titles()).toContain('Device Check');
});

// Last in this file: closing it counts for the rest of the app start.
test('it opens by itself once per app start, also after the screen is mounted anew', () => {
  const shown = () => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(
        <SafeAreaProvider initialMetrics={METRICS}>
          <DeviceCheck forceOpen={false} onClose={() => {}} />
        </SafeAreaProvider>,
      );
    });
    return tree;
  };
  const titles = (tree: ReactTestRenderer.ReactTestRenderer) => tree.root.findAllByType(Text).map(t => t.props.children);
  const first = shown();
  expect(titles(first)).toContain('Device Check');
  ReactTestRenderer.act(() => first.root.findAll(n => n.props.accessibilityLabel === 'Close Device Check' && !!n.props.onPress)[0].props.onPress());
  ReactTestRenderer.act(() => first.unmount());
  expect(titles(shown())).not.toContain('Device Check');
});
