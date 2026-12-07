/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import {Appearance} from 'react-native';

jest.mock('../specs/NativeBRCore', () => ({
  __esModule: true,
  default: {getArchitecture: () => 'arm64-v8a'},
}));
jest.mock('../specs/NativeBRCoreFS', () => ({
  __esModule: true,
  default: {
    getLastTreeUri: () => '',
    hasPersistedPermission: () => false,
    posixRoot: () => '/tmp/brcode-posix',
    mirrorSync: async () => {},
  },
}));
jest.mock('../specs/NativeBRCorePty', () => ({
  __esModule: true,
  default: {spawn: jest.fn(), write: jest.fn(), resize: jest.fn(), kill: jest.fn(), read: jest.fn()},
}));
jest.mock('../specs/NativeBRCoreProc', () => ({
  __esModule: true,
  default: {which: jest.fn(async () => { throw new Error('not found'); }), execFile: jest.fn()},
}));
jest.mock('../specs/NativeBRCoreApp', () => ({
  __esModule: true,
  default: {clipboard: jest.fn(), share: jest.fn(), openExternal: jest.fn(), appDirs: () => ({}), setLightNavigationBar: jest.fn()},
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-webview', () => ({
  WebView: () => null,
}));

import App from '../App';
import {refreshChrome} from '../src/ui/shell/useChrome';

test('renders correctly', async () => {
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<App />);
  });
});

test('status and navigation bar icons follow the theme: light icons on dark, dark icons on light', async () => {
  const nav = (require('../specs/NativeBRCoreApp').default as {setLightNavigationBar: jest.Mock}).setLightNavigationBar;
  const barStyle = async () => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(() => {
      tree = ReactTestRenderer.create(<App />);
    });
    const style = tree.root.findAll(node => node.props.barStyle !== undefined)[0].props.barStyle;
    tree.unmount();
    return style;
  };
  const scheme = jest.spyOn(Appearance, 'getColorScheme');
  scheme.mockReturnValue('dark');
  expect(await barStyle()).toBe('light-content');
  expect(nav).toHaveBeenLastCalledWith(false);
  scheme.mockReturnValue('light');
  refreshChrome();
  expect(await barStyle()).toBe('dark-content');
  expect(nav).toHaveBeenLastCalledWith(true);
  scheme.mockRestore();
});
