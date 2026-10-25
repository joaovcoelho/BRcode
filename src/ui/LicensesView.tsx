/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {Dimensions, StyleSheet, View} from 'react-native';
import {WebView} from 'react-native-webview';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

export function LicensesView() {
  // A fixed-height box with a flex WebView: the WebView scrolls the license pages itself, and this
  // pattern mounts reliably inside the card (a bare height on the WebView did not render on Android).
  return (
    <View style={styles.box}>
      <AnyWebView
        testID="licenses-webview"
        style={styles.web}
        originWhitelist={['file://*']}
        allowFileAccess
        allowingReadAccessToURL="file:///android_asset/"
        source={{uri: 'file:///android_asset/licenses/index.html'}}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {height: Math.round(Dimensions.get('window').height * 0.7)},
  web: {flex: 1, backgroundColor: '#1e1e1e'},
});
