/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {ReactNode} from 'react';
import {Modal, StyleSheet, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useKeyboardInset} from '../layout';

/** Transparent fade Modal whose content stays inside the safe area and above the keyboard (R10). */
export function SafeModal(props: {visible: boolean; onRequestClose: () => void; children: ReactNode}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  return (
    <Modal visible={props.visible} animationType="fade" transparent onRequestClose={props.onRequestClose}>
      <View
        style={[
          styles.fill,
          {paddingTop: insets.top, paddingBottom: insets.bottom + keyboard},
        ]}
      >
        {props.children}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1, backgroundColor: '#0008'},
});
