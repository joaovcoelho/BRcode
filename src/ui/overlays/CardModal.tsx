/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import type {ReactNode} from 'react';
import {ScrollView, StyleSheet, Text} from 'react-native';
import {Pressable} from '../Pressable';
import {chromeTokens} from '../../host/themes';
import {useThemeTokens} from '../shell/useChrome';
import {SafeModal} from './SafeModal';

/**
 * Centered card over a scrim; tapping the scrim or Back closes it. `scroll={false}` drops the outer
 * ScrollView for content that scrolls itself (a WebView): on Android the outer one steals its drags.
 * `themed` draws the card in the current theme; without it the card stays dark, for content with fixed light text.
 */
export function CardModal(props: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  scroll?: boolean;
  themed?: boolean;
  children: ReactNode;
}) {
  const current = useThemeTokens();
  const tokens = props.themed ? current : chromeTokens();
  return (
    <SafeModal visible={props.visible} onRequestClose={props.onClose}>
      <Pressable
        feedback={false}
        style={styles.scrim}
        onPress={props.onClose}
        accessibilityRole="button"
        accessibilityLabel={props.title ? `Dismiss ${props.title}` : 'Dismiss dialog'}
      >
        <Pressable
          feedback={false}
          style={[styles.card, {backgroundColor: tokens.card}]}
          onPress={() => undefined}
          accessible={false}
          accessibilityLabel={props.title ?? 'Dialog'}
        >
          {props.title ? <Text style={[styles.title, {color: tokens.fg}]}>{props.title}</Text> : null}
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
  card: {borderRadius: 6, padding: 16, maxHeight: '80%'},
  title: {fontWeight: '600', marginBottom: 12},
});
