/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {StyleSheet} from 'react-native';
import {WebView} from 'react-native-webview';
import type {WebViewMessageEvent} from 'react-native-webview';
import {encodeHostMessage, parseWebMessage} from './monaco/protocol';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

export type MonacoHandle = {
  load: (text: string) => void;
  requestSave: () => void;
};

type Props = {
  onReady?: () => void;
  onDirty?: (dirty: boolean) => void;
  onText?: (text: string) => void;
  saveArmed: boolean;
};

export const MonacoEditor = forwardRef<MonacoHandle, Props>(function MonacoEditor(
  {onReady, onDirty, onText, saveArmed},
  ref,
) {
  const web = useRef<{injectJavaScript: (s: string) => void} | null>(null);
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => ({
    load: (text: string) => {
      web.current?.injectJavaScript(
        `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(
          encodeHostMessage({type: 'load', text}),
        )}})); true;`,
      );
    },
    requestSave: () => {
      web.current?.injectJavaScript(
        `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(
          encodeHostMessage({type: 'saveRequest'}),
        )}})); true;`,
      );
    },
  }));

  useEffect(() => {
    if (!ready) {
      return;
    }
    onReady?.();
  }, [ready, onReady]);

  const onMessage = (event: WebViewMessageEvent) => {
    const msg = parseWebMessage(event.nativeEvent.data);
    if (!msg) {
      return;
    }
    if (msg.type === 'ready') {
      setReady(true);
      return;
    }
    if (msg.type === 'dirty') {
      onDirty?.(msg.dirty);
      return;
    }
    if (msg.type === 'text' && saveArmed) {
      onText?.(msg.text);
    }
  };

  return (
    <AnyWebView
      ref={web}
      style={styles.web}
      originWhitelist={['file://*']}
      allowFileAccess
      allowingReadAccessToURL="file:///android_asset/"
      mixedContentMode="never"
      nestedScrollEnabled
      hideKeyboardAccessoryView
      keyboardDisplayRequiresUserAction={false}
      textZoom={100}
      source={{uri: 'file:///android_asset/monaco/index.html'}}
      onMessage={onMessage}
    />
  );
});

const styles = StyleSheet.create({
  web: {flex: 1, backgroundColor: '#1e1e1e'},
});
