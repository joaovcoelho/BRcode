/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {createContext, useContext, useState, type ReactNode} from 'react';
import {ScrollView, StyleSheet, Text, View, type LayoutChangeEvent} from 'react-native';
import {Pressable} from '../Pressable';
import {useShared} from '../shell/styles';
import {useThemeTokens} from '../shell/useChrome';
import {SafeModal} from './SafeModal';

/** The card has too little height for its title, field and buttons under each other. */
const Short = createContext(false);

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
  const tokens = useThemeTokens();
  const [short, setShort] = useState(false);
  return (
    <Short.Provider value={short}>
    <SafeModal visible={props.visible} onRequestClose={props.onClose}>
      <Pressable
        feedback={false}
        style={[styles.scrim, short && styles.scrimShort]}
        onLayout={(e: LayoutChangeEvent) => setShort(e.nativeEvent.layout.height < SHORT_DP)}
        onPress={props.onClose}
        accessibilityRole="button"
        accessibilityLabel={props.title ? `Dismiss ${props.title}` : 'Dismiss dialog'}
      >
        <Pressable
          feedback={false}
          style={[styles.card, short && styles.cardShort, {backgroundColor: tokens.card}]}
          onPress={() => undefined}
          accessible={false}
          accessibilityLabel={props.title ?? 'Dialog'}
        >
          {props.title ? <Text style={[styles.title, short && styles.titleShort, {color: tokens.fg}]}>{props.title}</Text> : null}
          {props.scroll === false ? (
            props.children
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled">{props.children}</ScrollView>
          )}
        </Pressable>
      </Pressable>
    </SafeModal>
    </Short.Provider>
  );
}

/** A field and its buttons: under each other, or in one row when the keyboard leaves little height (a phone in landscape). */
export function CardField({field, buttons}: {field: ReactNode; buttons: ReactNode}) {
  const shared = useShared();
  const short = useContext(Short);
  return (
    <View style={short && styles.oneRow}>
      <View style={short && styles.grow}>{field}</View>
      <View style={[shared.cardRow, short && styles.noGap]}>{buttons}</View>
    </View>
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

const SHORT_DP = 240;

const styles = StyleSheet.create({
  scrimShort: {padding: 6},
  cardShort: {padding: 8, maxHeight: '100%'},
  titleShort: {marginBottom: 4},
  oneRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  grow: {flex: 1},
  noGap: {marginTop: 0},
  scrim: {flex: 1, justifyContent: 'center', padding: 24},
  card: {borderRadius: 6, padding: 16, maxHeight: '80%'},
  title: {fontWeight: '600', marginBottom: 12},
});
