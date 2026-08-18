/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import {StyleSheet} from 'react-native';
import {WebView} from 'react-native-webview';
import type {WebviewDTO} from '../host/webview';
import {postMessage} from '../host/webview';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

type Props = {
  dto: WebviewDTO;
};

export function ExtWebView({dto}: Props) {
  return (
    <AnyWebView
      testID={`webview-${dto.id}`}
      style={styles.web}
      originWhitelist={['file://*', 'https://localhost*', 'http://localhost*', 'https://127.0.0.1*']}
      mixedContentMode="never"
      allowFileAccess
      source={{html: dto.html, baseUrl: 'file:///android_asset/'}}
      onMessage={(event: {nativeEvent: {data: string}}) => {
        try {
          postMessage(dto.id, JSON.parse(event.nativeEvent.data));
        } catch {
          postMessage(dto.id, event.nativeEvent.data);
        }
      }}
    />
  );
}

const styles = StyleSheet.create({
  web: {flex: 1, backgroundColor: '#1e1e1e'},
});
