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
  default: {},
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
