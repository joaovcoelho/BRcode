/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, type ReactNode} from 'react';
import {Modal, StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {panelShown} from '../../services/panels';
import {useKeyboardInset} from '../layout';
import {useThemeTokens} from '../shell/useChrome';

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
      <View
        style={[
          styles.fill,
          {backgroundColor: scrim, paddingTop: insets.top, paddingBottom: insets.bottom + keyboard},
        ]}
      >
        {props.children}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
});
