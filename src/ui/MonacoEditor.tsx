/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {Keyboard, StyleSheet} from 'react-native';
import {WebView} from 'react-native-webview';
import type {WebViewMessageEvent} from 'react-native-webview';
import {getDecorations, getProviders, onDecorationsChanged, onProvidersChanged, requestFeature} from '../host/languageFeatures';
import {isLightTheme} from '../host/themes';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {acceptBufferVersion, encodeHostMessage, parseWebMessage} from './monaco/protocol';
import type {
  CodeActionDTO,
  CodeActionKind,
  CompletePosition,
  CompletionDTO,
  MarkerDTO,
  RangeDTO,
  SaveAck,
  TextEditDTO,
} from './monaco/protocol';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

export type MonacoHandle = {
  load: (text: string, language?: string, buffer?: {uri: string; dirty: boolean}) => void;
  requestSave: () => void;
  /** Echo the SaveAck from onText; the page stays dirty if the buffer moved on (#1). */
  saved: (ack?: SaveAck) => void;
  /** The active buffer was renamed: keep hot-exit streaming under the new uri. */
  bufferUri: (uri: string) => void;
  find: () => void;
  /** Runs a Monaco editor action (format, rename) with the providers the page has. */
  action: (id: string) => void;
  /** The code actions the page's providers offer at the selection; the host lists stay open until released. */
  codeActions: (only: CodeActionKind) => Promise<CodeActionDTO[]>;
  replace: () => void;
  goto: (line: number) => void;
  wrap: (enabled: boolean) => void;
  font: (size: number) => void;
  options: (options: Record<string, unknown>) => void;
  diagnostics: (items: MarkerDTO[]) => void;
  completions: (items: CompletionDTO[], requestId: number) => void;
  breakpoints: (lines: number[]) => void;
  key: (key: string) => void;
  diff: (original: string, modified: string, language?: string) => void;
  closeDiff: () => void;
  /** All edits in one undoable step, against the current text. */
  applyEdits: (edits: TextEditDTO[]) => void;
  setSelection: (range: RangeDTO, reveal: boolean) => void;
};

type Props = {
  onReady?: () => void;
  onDirty?: (dirty: boolean) => void;
  onText?: (text: string, ack: SaveAck) => void;
  onBufferText?: (uri: string, text: string, versionId: number) => void;
  onCursor?: (line: number, column: number) => void;
  onSelection?: (selection: RangeDTO, visibleRange?: RangeDTO) => void;
  onComplete?: (requestId: number, position: CompletePosition) => void;
  onToggleBreakpoint?: (line: number) => void;
  onFocusChange?: (focused: boolean) => void;
  saveArmed: boolean;
};

export const MonacoEditor = forwardRef<MonacoHandle, Props>(function MonacoEditor(
  {
    onReady,
    onDirty,
    onText,
    onBufferText,
    onCursor,
    onSelection,
    onComplete,
    onToggleBreakpoint,
    onFocusChange,
    saveArmed,
  },
  ref,
) {
  const {themeId} = useChrome();
  const styles = useStyles(makeStyles);
  const monacoTheme = isLightTheme(themeId) ? 'vs' : 'vs-dark';
  const web = useRef<{injectJavaScript: (s: string) => void; requestFocus?: () => void} | null>(
    null,
  );
  const [ready, setReady] = useState(false);
  const versions = useRef<Record<string, number>>({});
  // Messages sent before the page posts `ready` (a fresh mount after the welcome view) would be lost.
  const queued = useRef<string[] | null>([]);
  const codeActionRequests = useRef<Record<number, (items: CodeActionDTO[]) => void>>({});
  const codeActionId = useRef(0);
  const inject = (payload: string) =>
    web.current?.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message',{data:${JSON.stringify(payload)}})); true;`,
    );
  const send = (msg: Parameters<typeof encodeHostMessage>[0]) => {
    const payload = encodeHostMessage(msg);
    if (queued.current) {
      queued.current.push(payload);
    } else {
      inject(payload);
    }
  };

  useImperativeHandle(ref, () => ({
    load: (text: string, language = 'plaintext', buffer?: {uri: string; dirty: boolean}) => {
      send({type: 'load', text, language, ...buffer});
    },
    requestSave: () => send({type: 'saveRequest'}),
    saved: (ack?: SaveAck) => send({type: 'saveResult', ok: true, ...ack}),
    bufferUri: (uri: string) => send({type: 'bufferUri', uri}),
    find: () => send({type: 'find'}),
    action: (id: string) => {
      // The rename box needs the soft keyboard, which needs Android focus on the WebView.
      web.current?.requestFocus?.();
      send({type: 'action', id});
    },
    codeActions: (only: CodeActionKind) =>
      new Promise<CodeActionDTO[]>(resolve => {
        const requestId = ++codeActionId.current;
        codeActionRequests.current[requestId] = resolve;
        send({type: 'codeActions', only, requestId});
      }),
    replace: () => send({type: 'replace'}),
    goto: (line: number) => send({type: 'goto', line}),
    wrap: (enabled: boolean) => send({type: 'wrap', enabled}),
    font: (size: number) => send({type: 'font', size}),
    options: (options: Record<string, unknown>) => send({type: 'options', options}),
    diagnostics: (items: MarkerDTO[]) => send({type: 'diagnostics', items}),
    completions: (items: CompletionDTO[], requestId: number) =>
      send({type: 'completions', items, requestId}),
    breakpoints: (lines: number[]) => send({type: 'breakpoints', lines}),
    key: (key: string) => send({type: 'key', key}),
    diff: (original: string, modified: string, language?: string) =>
      send({type: 'diff', original, modified, language}),
    closeDiff: () => send({type: 'diffClose'}),
    applyEdits: (edits: TextEditDTO[]) => send({type: 'applyEdits', edits}),
    setSelection: (range: RangeDTO, reveal: boolean) => send({type: 'setSelection', range, reveal}),
  }));

  // Callers pass an inline onReady: a ref keeps this to one call per ready transition.
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  useEffect(() => {
    if (ready) {
      onReadyRef.current?.();
    }
  }, [ready]);

  useEffect(
    () => onProvidersChanged(items => send({type: 'providers', items})),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
    [],
  );

  useEffect(
    () => onDecorationsChanged(items => send({type: 'decorations', items})),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
    [],
  );

  useEffect(
    () => send({type: 'theme', theme: monacoTheme}),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
    [monacoTheme],
  );

  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => send({type: 'blur'}));
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- send only reads refs
  }, []);

  const onMessage = (event: WebViewMessageEvent) => {
    const msg = parseWebMessage(event.nativeEvent.data);
    if (!msg) {
      return;
    }
    if (msg.type === 'ready') {
      versions.current = {}; // a reloaded page restarts its versionIds
      const pending = queued.current ?? [];
      queued.current = null;
      pending.forEach(inject);
      if (getProviders().length) {
        send({type: 'providers', items: getProviders()});
      }
      if (getDecorations().length) {
        send({type: 'decorations', items: getDecorations()});
      }
      setReady(true);
      return;
    }
    if (msg.type === 'dirty') {
      onDirty?.(msg.dirty);
      return;
    }
    if (msg.type === 'bufferText') {
      if (acceptBufferVersion(versions.current, msg.uri, msg.versionId)) {
        onBufferText?.(msg.uri, msg.text, msg.versionId);
      }
      return;
    }
    if (msg.type === 'text' && saveArmed) {
      onText?.(msg.text, {uri: msg.uri, versionId: msg.versionId});
    }
    if (msg.type === 'cursor') {
      onCursor?.(msg.line, msg.column);
    }
    if (msg.type === 'selection') {
      onSelection?.(msg.selection, msg.visibleRange);
    }
    if (msg.type === 'complete') {
      onComplete?.(msg.requestId, msg.position);
    }
    if (msg.type === 'feature') {
      const {requestId} = msg;
      void requestFeature(msg.name, msg.args).then(result => send({type: 'featureResult', requestId, result}));
    }
    if (msg.type === 'codeActions') {
      codeActionRequests.current[msg.requestId]?.(msg.items);
      delete codeActionRequests.current[msg.requestId];
    }
    if (msg.type === 'focus') {
      onFocusChange?.(msg.focused);
    }
    if (msg.type === 'toggleBreakpoint') {
      onToggleBreakpoint?.(msg.line);
    }
    if (msg.type === 'requestFocus') {
      // A tap on non-editable page content never gives the WebView Android focus, and
      // without it the page cannot raise the soft keyboard (KTD12 spike).
      web.current?.requestFocus?.();
    }
  };

  return (
    <AnyWebView
      ref={web}
      style={styles.web}
      onLayout={() => send({type: 'revealCaret'})}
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

const makeStyles = ({tokens}: Chrome) => StyleSheet.create({
  web: {flex: 1, backgroundColor: tokens.bg},
});
