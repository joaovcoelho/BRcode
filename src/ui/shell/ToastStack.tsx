/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { Pressable, StyleSheet, Text, View } from 'react-native';

type Props = {
  toasts: string[];
  onDismiss: (text: string) => void;
};

/** Oldest on top, newest at the bottom; the newest carries the `status-toast` test id. */
export function ToastStack({ toasts, onDismiss }: Props) {
  if (!toasts.length) {
    return null;
  }
  return (
    <View style={styles.stack} pointerEvents="box-none">
      {toasts.map((text, i) => (
        <Pressable
          key={text}
          accessibilityRole="button"
          accessibilityLabel={`Dismiss: ${text}`}
          onPress={() => onDismiss(text)}
          style={styles.toast}
        >
          <Text testID={i === toasts.length - 1 ? 'status-toast' : undefined} style={styles.text} numberOfLines={3}>
            {text}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { position: 'absolute', top: 8, left: 12, right: 12, gap: 6 },
  toast: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#252526',
    borderLeftWidth: 3,
    borderLeftColor: '#007acc',
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    elevation: 6,
  },
  text: { color: '#fff' },
});
