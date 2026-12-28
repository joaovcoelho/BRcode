/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, } from 'react-native';
import {Pressable} from './Pressable';
import {Icon} from './Icon';
import {SafeModal} from './overlays/SafeModal';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {TextInput} from './TextInput';

type Props = {
  text: string | null;
  onClose: () => void;
};

export function HoverOverlay({text, onClose}: Props) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <SafeModal visible={!!text} onRequestClose={onClose}>
      <Pressable feedback={false} style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss hover">
        <Pressable feedback={false} style={styles.card} onPress={() => undefined} accessible={false} accessibilityLabel="Hover details">
          <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close hover">
            <Icon name="close" size={z(18)} />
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

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    scrim: {flex: 1, justifyContent: 'center', padding: z(24)},
    card: {backgroundColor: tokens.card, borderRadius: 6, padding: z(16), maxHeight: '80%'},
    close: {minHeight: tap, minWidth: tap, alignSelf: 'flex-end', justifyContent: 'center'},
    escape: {height: 0, width: 0, opacity: 0, padding: 0},
    body: {color: tokens.fgSoft, fontSize: z(15)},
  });
