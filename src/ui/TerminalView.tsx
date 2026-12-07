/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useMemo, useRef} from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import BRTerminalView from '../../specs/BRTerminalViewNativeComponent';
import {readSetting, useChrome} from './shell/useChrome';

const DEFAULT_FONT_SIZE = 14;
const MIN_FONT_SIZE = 6;
const MAX_FONT_SIZE = 100;

/** terminal.integrated.fontSize, clamped to VS Code's range. */
export function terminalFontSize(): number {
  const size = readSetting('terminal.integrated.fontSize');
  if (typeof size !== 'number' || !Number.isFinite(size)) {
    return DEFAULT_FONT_SIZE;
  }
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size)));
}

/**
 * Line mode: rendered terminal text, selectable, follows output unless the user scrolled up (KTD6).
 * With `nativeSessionId`, Termux's TerminalView renders that PTY session instead (T1).
 */
export function TerminalView({
  text,
  nativeSessionId,
  editable,
  ctrlArmed,
  onCtrlUsed,
}: {
  text: string;
  nativeSessionId?: string | null;
  editable?: boolean;
  ctrlArmed?: boolean;
  onCtrlUsed?: () => void;
}) {
  const {tokens, z} = useChrome();
  const fontSize = z(terminalFontSize());
  const textStyle = useMemo(() => ({color: tokens.terminalFg, fontSize}), [tokens, fontSize]);
  const scroll = useRef<ScrollViewInstance>(null);
  const following = useRef(true);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const {contentOffset, contentSize, layoutMeasurement} = e.nativeEvent;
    following.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 24;
  };
  if (nativeSessionId) {
    return (
      <BRTerminalView
        testID="term-native"
        sessionId={nativeSessionId}
        editable={editable !== false}
        ctrlArmed={!!ctrlArmed}
        onCtrlUsed={onCtrlUsed}
        style={styles.native}
      />
    );
  }
  return (
    <ScrollView
      testID="term-view"
      ref={scroll}
      style={styles.log}
      onScroll={onScroll}
      scrollEventThrottle={100}
      onContentSizeChange={() => {
        if (following.current) {
          scroll.current?.scrollToEnd({animated: false});
        }
      }}
    >
      <Text testID="term-text" selectable style={[styles.text, textStyle]}>
        {text}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  log: {flex: 1, paddingHorizontal: 12},
  // TerminalView draws from x = 0 and ignores padding.
  native: {flex: 1, marginHorizontal: 6},
  text: {fontFamily: 'monospace'},
});
