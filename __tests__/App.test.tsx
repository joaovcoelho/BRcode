/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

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
  default: {clipboard: jest.fn(), share: jest.fn(), openExternal: jest.fn(), appDirs: () => ({})},
}));
jest.mock('react-native-webview', () => ({
  WebView: () => null,
}));

import App from '../App';

test('renders correctly', async () => {
  await ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<App />);
  });
});
