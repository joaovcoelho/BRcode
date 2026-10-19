/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useRef} from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import BRTerminalView from '../../specs/BRTerminalViewNativeComponent';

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
      <Text testID="term-text" selectable style={styles.text}>
        {text}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  log: {flex: 1, paddingHorizontal: 12},
  // TerminalView draws from x = 0 and ignores padding.
  native: {flex: 1, marginHorizontal: 6},
  text: {color: '#ccc', fontFamily: 'monospace', fontSize: 13},
});
