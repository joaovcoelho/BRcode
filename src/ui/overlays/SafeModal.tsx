/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState, type ReactNode, type RefObject} from 'react';
import {Keyboard, Modal, StyleSheet, View, type TextInputInstance} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {panelShown} from '../../services/panels';
import BRKeyGate from '../../../specs/BRKeyGateNativeComponent';
import {modalShown, useSuppressed} from '../keyboard/physical';
import {PhysicalKeyboardCard} from '../keyboard/PhysicalKeyboardCard';
import {useKeyboardInset} from '../layout';
import {useThemeTokens} from '../shell/useChrome';

const KEYBOARD_DELAY_MS = 80;
const KEYBOARD_RETRY_MS = 500;
let modals = 0;

/**
 * Focuses a dialog's field so that the keyboard comes. Android ignores the request until the dialog's window
 * takes input, a little after it is shown.
 */
export function focusWithKeyboard(field: RefObject<TextInputInstance | null>): () => void {
  const first = setTimeout(() => field.current?.focus(), KEYBOARD_DELAY_MS);
  const second = setTimeout(() => {
    if (!Keyboard.isVisible()) {
      field.current?.blur();
      field.current?.focus();
    }
  }, KEYBOARD_RETRY_MS);
  return () => {
    clearTimeout(first);
    clearTimeout(second);
  };
}

/**
 * Transparent fade Modal whose content stays inside the safe area and above the keyboard (R10). Both bar
 * flags make the dialog window edge to edge: otherwise RN wraps it in a fitsSystemWindows frame that already
 * subtracts the bars and the resized keyboard, and the padding below counts them a second time.
 */
/** `onShow`: the window is there. A field focused before that can miss the keyboard. */
export function SafeModal(props: {visible: boolean; onRequestClose: () => void; onShow?: () => void; fade?: boolean; children: ReactNode}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const {scrim} = useThemeTokens();
  useEffect(() => (props.visible ? panelShown() : undefined), [props.visible]);
  const [id] = useState(() => ++modals);
  const keysGated = useSuppressed();
  useEffect(() => (props.visible ? modalShown(id) : undefined), [props.visible, id]);
  return (
    <Modal
      visible={props.visible}
      animationType={props.fade === false ? 'none' : 'fade'}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={props.onRequestClose}
      onShow={props.onShow}
    >
      <BRKeyGate active={keysGated} style={styles.fill}>
        <View
          style={[
            styles.fill,
            {backgroundColor: scrim, paddingTop: insets.top, paddingBottom: insets.bottom + keyboard},
          ]}
        >
          {props.children}
          <PhysicalKeyboardCard host={id} area={{top: insets.top, bottom: insets.bottom + keyboard}} />
        </View>
      </BRKeyGate>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
});
