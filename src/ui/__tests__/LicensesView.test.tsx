/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

jest.mock('../../host/configuration', () => ({
  ...jest.requireActual('../../host/configuration'),
  getConfiguration: (key: string) => {
    if (key === 'window.autoDetectColorScheme') {
      return false;
    }
    return key === 'workbench.colorTheme' ? 'Default Light Modern' : undefined;
  },
}));

import {StyleSheet, type StyleProp, type ViewStyle} from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import {DARK_TOKENS, LIGHT_TOKENS} from '../../host/themes';
import {LicensesView} from '../LicensesView';
import {refreshChrome} from '../shell/useChrome';

let webProps: {style: StyleProp<ViewStyle>;injectedJavaScriptBeforeContentLoaded: string} | null = null;
jest.mock('react-native-webview', () => ({
  WebView: (props: typeof webProps) => {
    webProps = props;
    return null;
  },
}));

test('in a light theme the web view and the page variables use the light tokens', () => {
  ReactTestRenderer.act(() => refreshChrome());
  ReactTestRenderer.act(() => {
    ReactTestRenderer.create(<LicensesView />);
  });
  expect(StyleSheet.flatten(webProps?.style)!.backgroundColor).toBe(LIGHT_TOKENS.bg);
  const script = webProps?.injectedJavaScriptBeforeContentLoaded ?? '';
  expect(script).toContain(`--bg:${LIGHT_TOKENS.bg}`);
  expect(script).toContain(`--fg:${LIGHT_TOKENS.fgDim}`);
  expect(script).not.toContain(DARK_TOKENS.bg);
});
