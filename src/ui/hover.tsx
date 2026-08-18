/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Modal, Pressable, StyleSheet, Text, TextInput} from 'react-native';

type Props = {
  text: string | null;
  onClose: () => void;
};

export function HoverOverlay({text, onClose}: Props) {
  return (
    <Modal visible={!!text} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Dismiss hover">
        <Pressable style={styles.card} onPress={() => undefined}>
          <Pressable onPress={onClose} style={styles.close} accessibilityLabel="Close hover">
            <Text style={styles.closeLabel}>×</Text>
          </Pressable>
          <TextInput
            style={styles.escape}
            showSoftInputOnFocus={false}
            autoFocus
            caretHidden
            onKeyPress={event => {
              if (event.nativeEvent.key === 'Escape') {
                onClose();
              }
            }}
          />
          <Text style={styles.body}>{text}</Text>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 24},
  card: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, maxHeight: '80%'},
  close: {minHeight: 44, minWidth: 44, alignSelf: 'flex-end', justifyContent: 'center'},
  closeLabel: {color: '#eee', fontSize: 22, textAlign: 'center'},
  escape: {height: 0, width: 0, opacity: 0, padding: 0},
  body: {color: '#eee', fontSize: 15},
});
