/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {StyleSheet, useWindowDimensions, View} from 'react-native';
import {WebView} from 'react-native-webview';
import type {ChromeTokens} from '../host/themes';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

/** The CSS variables the pages from scripts/copy-licenses.js read; the pages default to the dark values. */
export const licensesThemeJs = (tokens: ChromeTokens) => {
  const css = `--bg:${tokens.bg};--fg:${tokens.fgDim};--link:${tokens.link};--border:${tokens.outline};--card:${tokens.sidebar}`;
  // At document start documentElement can still be null; then the variables go on at DOMContentLoaded.
  return (
    `(function(){var css=${JSON.stringify(css)};if(document.documentElement){document.documentElement.style.cssText=css;}` +
    `else{document.addEventListener('DOMContentLoaded',function(){document.documentElement.style.cssText=css;});}})();true;`
  );
};

export function LicensesView() {
  const {height} = useWindowDimensions();
  const styles = useStyles(makeStyles);
  const {tokens, themeId} = useChrome();
  // A fixed-height box with a flex WebView: the WebView scrolls the license pages itself, and this
  // pattern mounts reliably inside the card (a bare height on the WebView did not render on Android).
  // flexShrink keeps it inside the card's maxHeight once the title and padding are added.
  return (
    <View style={[styles.box, {height: Math.round(height * 0.7)}]}>
      <AnyWebView
        // The theme is injected at page load only: a new theme loads the page again.
        key={themeId}
        testID="licenses-webview"
        style={styles.web}
        originWhitelist={['file://*']}
        allowFileAccess
        allowingReadAccessToURL="file:///android_asset/"
        injectedJavaScriptBeforeContentLoaded={licensesThemeJs(tokens)}
        // The library runs the early script from onPageStarted, which can miss the new document.
        injectedJavaScript={licensesThemeJs(tokens)}
        source={{uri: 'file:///android_asset/licenses/index.html'}}
      />
    </View>
  );
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    box: {flexShrink: 1},
    web: {flex: 1, backgroundColor: tokens.bg},
  });
