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
import type {CompletionDTO, MarkerDTO} from './monaco/protocol';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

export type MonacoHandle = {
  load: (text: string, language?: string) => void;
  requestSave: () => void;
  find: () => void;
  replace: () => void;
  goto: (line: number) => void;
  wrap: (enabled: boolean) => void;
  font: (size: number) => void;
  diagnostics: (items: MarkerDTO[]) => void;
  completions: (items: CompletionDTO[], requestId: number) => void;
  breakpoints: (lines: number[]) => void;
};

type Props = {
  onReady?: () => void;
  onDirty?: (dirty: boolean) => void;
  onText?: (text: string) => void;
  onCursor?: (line: number, column: number) => void;
  onComplete?: (requestId: number, position: {line: number; column: number}) => void;
  onToggleBreakpoint?: (line: number) => void;
  saveArmed: boolean;
};

export const MonacoEditor = forwardRef<MonacoHandle, Props>(function MonacoEditor(
  {onReady, onDirty, onText, onCursor, onComplete, onToggleBreakpoint, saveArmed},
  ref,
) {
  const web = useRef<{injectJavaScript: (s: string) => void} | null>(null);
  const [ready, setReady] = useState(false);
  const send = (msg: Parameters<typeof encodeHostMessage>[0]) => {
    web.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(
        encodeHostMessage(msg),
      )}})); true;`,
    );
  };

  useImperativeHandle(ref, () => ({
    load: (text: string, language = 'plaintext') => {
      send({type: 'load', text, language});
    },
    requestSave: () => send({type: 'saveRequest'}),
    find: () => send({type: 'find'}),
    replace: () => send({type: 'replace'}),
    goto: (line: number) => send({type: 'goto', line}),
    wrap: (enabled: boolean) => send({type: 'wrap', enabled}),
    font: (size: number) => send({type: 'font', size}),
    diagnostics: (items: MarkerDTO[]) => send({type: 'diagnostics', items}),
    completions: (items: CompletionDTO[], requestId: number) =>
      send({type: 'completions', items, requestId}),
    breakpoints: (lines: number[]) => send({type: 'breakpoints', lines}),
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
    if (msg.type === 'cursor') {
      onCursor?.(msg.line, msg.column);
    }
    if (msg.type === 'complete') {
      onComplete?.(msg.requestId, msg.position);
    }
    if (msg.type === 'toggleBreakpoint') {
      onToggleBreakpoint?.(msg.line);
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
