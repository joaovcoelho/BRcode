/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useEffect, useMemo, useRef} from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import BRTerminalView from '../../specs/BRTerminalViewNativeComponent';
import {getConfiguration} from '../host/configuration';
import {isLightTheme} from '../host/themes';
import {clearFocus, setFocus, show} from './keyboard/controller';
import type {OpenOn} from './monaco/protocol';
import {useChrome} from './shell/useChrome';
import {useConfigVersion} from './shell/useConfigVersion';

/** brcode.keyboard.openOn, re-read on every setting write. */
export function useOpenOn(): OpenOn {
  useConfigVersion();
  try {
    return getConfiguration('brcode.keyboard.openOn') === 'singleTap' ? 'singleTap' : 'doubleTap';
  } catch {
    return 'doubleTap'; // no services yet
  }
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
  const {themeId, tokens, z, terminalFontSize} = useChrome();
  const fontSize = z(terminalFontSize);
  const openOn = useOpenOn();
  const textStyle = useMemo(() => ({color: tokens.terminalFg, fontSize}), [tokens, fontSize]);
  const scroll = useRef<ScrollViewInstance>(null);
  const following = useRef(true);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const {contentOffset, contentSize, layoutMeasurement} = e.nativeEvent;
    following.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 24;
  };
  // Unmounting and closing the panel send no blur (line mode) or an unheard one (native).
  useEffect(() => () => clearFocus('terminal'), []);
  useEffect(() => {
    if (editable === false) {
      clearFocus('terminal');
    }
  }, [editable]);
  if (nativeSessionId) {
    return (
      <BRTerminalView
        testID="term-native"
        sessionId={nativeSessionId}
        editable={editable !== false}
        ctrlArmed={!!ctrlArmed}
        light={isLightTheme(themeId)}
        openOn={openOn}
        onCtrlUsed={onCtrlUsed}
        onOpenKeyboard={show}
        onFocusChange={e => (e.nativeEvent.focused ? setFocus('terminal') : clearFocus('terminal'))}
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
