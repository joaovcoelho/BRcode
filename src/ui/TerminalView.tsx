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
import BRTerminalView, {Commands} from '../../specs/BRTerminalViewNativeComponent';
import {getConfiguration} from '../host/configuration';
import {useSshSessions} from '../host/ssh/link';
import {terminalPalette} from '../host/themes';
import {ask, clearFocus, getKeyboardState, hide, setFocus, show, showTapHint, type Stroke} from './keyboard/controller';
import {sendNativeKey} from './keyboard/deliver';
import {isSuppressed, physicalTap} from './keyboard/physical';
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
  altArmed,
  shiftArmed,
  lockedMods,
  onCtrlUsed,
}: {
  text: string;
  nativeSessionId?: string | null;
  editable?: boolean;
  ctrlArmed?: boolean;
  altArmed?: boolean;
  shiftArmed?: boolean;
  lockedMods?: number;
  onCtrlUsed?: () => void;
}) {
  const {themeId, tokens, z, terminalFontSize} = useChrome();
  const fontSize = z(terminalFontSize);
  const openOn = useOpenOn();
  const textStyle = useMemo(() => ({color: tokens.terminalFg, fontSize}), [tokens, fontSize]);
  const scroll = useRef<ScrollViewInstance>(null);
  const native = useRef<React.ElementRef<typeof BRTerminalView>>(null);
  // The bar's target is registered at focus time; a restarted shell changes the session under it.
  const session = useRef(nativeSessionId);
  session.current = nativeSessionId;
  const sendStroke = (stroke: Stroke) => {
    if (native.current && session.current) {
      const id = session.current;
      sendNativeKey(stroke, {
        sendKey: (keyCode, mods) => Commands.sendKey(native.current!, keyCode, mods),
        // Lazy: host/pty loads the native modules.
        write: bytes => void require('../host/pty').write(id, bytes).catch(() => {}),
      });
    }
  };
  // A terminal on a machine opens ready to type the password.
  const wantsKeyboard = useSshSessions(s => !!nativeSessionId && s.keyboardFor === nativeSessionId);
  useEffect(() => {
    if (wantsKeyboard && editable !== false && native.current) {
      Commands.openKeyboard(native.current);
      useSshSessions.setState({keyboardFor: null});
    }
  }, [wantsKeyboard, editable]);
  // A tap means Termux has the focus, even when its focus event was lost.
  const focusSelf = () => setFocus('terminal', undefined, sendStroke);
  // A tap, not a scroll or a hold: three of them ask for the keyboard that a physical one keeps closed.
  const touch = useRef({x: 0, y: 0, t: 0});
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
        ref={native}
        testID="term-native"
        sessionId={nativeSessionId}
        editable={editable !== false}
        ctrlArmed={!!ctrlArmed}
        altArmed={!!altArmed}
        shiftArmed={!!shiftArmed}
        lockedMods={lockedMods ?? 0}
        palette={terminalPalette(themeId).join(',')}
        openOn={openOn}
        onCtrlUsed={onCtrlUsed}
        onTouchStart={({nativeEvent: {pageX, pageY}}) => {
          touch.current = {x: pageX, y: pageY, t: Date.now()};
        }}
        onTouchEnd={({nativeEvent: {pageX, pageY}}) => {
          const {x, y, t} = touch.current;
          if (isSuppressed() && Date.now() - t < 500 && Math.hypot(pageX - x, pageY - y) < 10 && physicalTap('terminal', pageX, pageY)) {
            focusSelf();
            ask();
          }
        }}
        onOpenKeyboard={() => {
          focusSelf();
          if (isSuppressed()) {
            return;
          }
          // In double-tap mode the same gesture closes an open keyboard.
          if (openOn === 'doubleTap' && getKeyboardState().visible) {
            hide();
          } else {
            show();
          }
        }}
        onTapHint={e => {
          focusSelf();
          showTapHint('terminal', e.nativeEvent.y);
        }}
        onFocusChange={e => (e.nativeEvent.focused ? focusSelf() : clearFocus('terminal'))}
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
  // Termux draws at least 4 rows, past a lower view and over what follows it.
  // shortcut: 80 dp is 4 rows at the default 13 dp font, not at a pinched-up one; upgrade when the view reports its row height.
  native: {flex: 1, minHeight: 80, marginHorizontal: 6},
  text: {fontFamily: 'monospace'},
});
