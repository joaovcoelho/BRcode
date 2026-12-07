/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, View} from 'react-native';
import {SafeModal} from '../overlays/SafeModal';
import {useSheet} from '../overlays/sheet';
import {shared} from './styles';

type Props = {
  visible: boolean;
  onClose: () => void;
  onRunFile: () => void;
  onStartDebugging: () => void;
  onRunAndDebug: () => void;
};

/** Menu of the title bar Run button: opened by its arrow, a long press or the accessibility action. */
export function RunMenu({visible, onClose, onRunFile, onStartDebugging, onRunAndDebug}: Props) {
  const items: Array<[string, () => void]> = [
    ['Run File', onRunFile],
    ['Start Debugging', onStartDebugging],
    ['Run and Debug', onRunAndDebug],
  ];
  const sheet = useSheet();
  return (
    <SafeModal visible={visible} onRequestClose={onClose}>
      <Pressable style={sheet.scrim ?? styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss menu">
        <View style={[styles.menu, sheet.card]}>
          {items.map(([label, action]) => (
            <Pressable
              key={label}
              style={shared.menuRow}
              onPress={() => {
                onClose();
                action();
              }}
              accessibilityRole="button"
              accessibilityLabel={label}>
              <Text style={shared.menuLabel}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </Pressable>
    </SafeModal>
  );
}

const styles = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'flex-start', alignItems: 'flex-end', paddingTop: 48, paddingRight: 8},
  menu: {backgroundColor: '#3c3c3c', minWidth: 200, borderRadius: 4, paddingVertical: 4},
});
