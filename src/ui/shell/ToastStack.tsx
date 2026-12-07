/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Pressable } from '../Pressable';
import type { ChromeTokens } from '../../host/themes';
import { useChrome, type Chrome } from './useChrome';

type Props = {
  toasts: string[];
  onDismiss: (text: string) => void;
};

/** Oldest on top, newest at the bottom; the newest carries the `status-toast` test id. */
export function ToastStack({ toasts, onDismiss }: Props) {
  const { tokens, z, tap } = useChrome();
  const styles = useMemo(() => makeStyles(tokens, z, tap), [tokens, z, tap]);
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

const makeStyles = (tokens: ChromeTokens, z: Chrome['z'], tap: number) =>
  StyleSheet.create({
    stack: { position: 'absolute', top: z(8), left: z(12), right: z(12), gap: z(6) },
    toast: {
      minHeight: tap,
      justifyContent: 'center',
      backgroundColor: tokens.toastBg,
      borderLeftWidth: 3,
      borderLeftColor: tokens.accent,
      borderRadius: 4,
      paddingHorizontal: z(12),
      paddingVertical: z(10),
      elevation: 6,
    },
    text: { color: tokens.fg, fontSize: z(14) },
  });
