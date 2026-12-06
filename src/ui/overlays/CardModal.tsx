/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import type {ReactNode} from 'react';
import {Pressable, ScrollView, StyleSheet, Text} from 'react-native';
import {SafeModal} from './SafeModal';

/**
 * Centered card over a scrim; tapping the scrim or Back closes it. `scroll={false}` drops the outer
 * ScrollView for content that scrolls itself (a WebView): on Android the outer one steals its drags.
 */
export function CardModal(props: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  scroll?: boolean;
  children: ReactNode;
}) {
  return (
    <SafeModal visible={props.visible} onRequestClose={props.onClose}>
      <Pressable
        style={styles.scrim}
        onPress={props.onClose}
        accessibilityRole="button"
        accessibilityLabel={props.title ? `Dismiss ${props.title}` : 'Dismiss dialog'}
      >
        <Pressable
          style={styles.card}
          onPress={() => undefined}
          accessible={false}
          accessibilityLabel={props.title ?? 'Dialog'}
        >
          {props.title ? <Text style={styles.title}>{props.title}</Text> : null}
          {props.scroll === false ? (
            props.children
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled">{props.children}</ScrollView>
          )}
        </Pressable>
      </Pressable>
    </SafeModal>
  );
}

/** onKeyPress handler for a TextInput inside a card: hardware Escape closes it. */
export function onEscapeKey(close: () => void) {
  return (event: {nativeEvent: {key: string}}) => {
    if (event.nativeEvent.key === 'Escape') {
      close();
    }
  };
}

const styles = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'center', padding: 24},
  card: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, maxHeight: '80%'},
  title: {color: '#fff', fontWeight: '600', marginBottom: 12},
});
