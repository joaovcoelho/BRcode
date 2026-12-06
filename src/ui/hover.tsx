/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, TextInput} from 'react-native';
import {Icon} from './Icon';
import {SafeModal} from './overlays/SafeModal';

type Props = {
  text: string | null;
  onClose: () => void;
};

export function HoverOverlay({text, onClose}: Props) {
  return (
    <SafeModal visible={!!text} onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss hover">
        <Pressable style={styles.card} onPress={() => undefined} accessible={false} accessibilityLabel="Hover details">
          <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close hover">
            <Icon name="close" size={18} />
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
    </SafeModal>
  );
}

const styles = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'center', padding: 24},
  card: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, maxHeight: '80%'},
  close: {minHeight: 44, minWidth: 44, alignSelf: 'flex-end', justifyContent: 'center'},
  escape: {height: 0, width: 0, opacity: 0, padding: 0},
  body: {color: '#eee', fontSize: 15},
});
