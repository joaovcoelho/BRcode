/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

let mockTheme = 'Light 2026';
jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? mockTheme : undefined;
  },
}));

import {StyleSheet, type StyleProp, type ViewStyle} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {chromeTokens} from '../../host/themes';
import {LicensesView} from '../LicensesView';
import {refreshChrome} from '../shell/useChrome';

const DARK_TOKENS = chromeTokens('Dark 2026');
const LIGHT_TOKENS = chromeTokens('Light 2026');

let webProps: {style: StyleProp<ViewStyle>;injectedJavaScriptBeforeContentLoaded: string} | null = null;
let mockMounts = 0;
jest.mock('react-native-webview', () => ({
  WebView: (props: typeof webProps) => {
    webProps = props;
    require('react').useEffect(() => {
      mockMounts += 1;
    }, []);
    return null;
  },
}));

test('in a light theme the web view and the page variables use the light tokens', () => {
  ReactTestRenderer.act(() => refreshChrome());
  let tree!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    tree = ReactTestRenderer.create(<LicensesView />);
  });
  expect(StyleSheet.flatten(webProps?.style)!.backgroundColor).toBe(LIGHT_TOKENS.bg);
  const script = webProps?.injectedJavaScriptBeforeContentLoaded ?? '';
  expect(script).toContain(`--bg:${LIGHT_TOKENS.bg}`);
  expect(script).toContain(`--fg:${LIGHT_TOKENS.fgDim}`);
  expect(script).not.toContain(DARK_TOKENS.bg);
  ReactTestRenderer.act(() => tree.unmount());
});

test('a theme change loads the page again, so the new variables are injected', () => {
  mockTheme = 'Light 2026';
  ReactTestRenderer.act(() => refreshChrome());
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<LicensesView />);
  });
  const before = mockMounts;
  mockTheme = 'Dark 2026';
  ReactTestRenderer.act(() => refreshChrome());
  expect(mockMounts).toBe(before + 1);
  expect(webProps?.injectedJavaScriptBeforeContentLoaded).toContain(`--bg:${DARK_TOKENS.bg}`);
});
