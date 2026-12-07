/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ScrollView, StyleSheet, Text, TextInput} from 'react-native';
import {Pressable} from '../Pressable';
import {filterCommands, paletteCommands} from '../commands';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {SafeModal} from './SafeModal';
import {isMark, markText} from './marks';
import {useSheet} from './sheet';

/** Command palette: the filtered list scrolls inside the card, like Quick Open (R10). */
export function Palette(props: {
  visible: boolean;
  query: string;
  onQuery: (query: string) => void;
  onClose: () => void;
  onRun: (id: string) => void;
}) {
  const {visible, query, onQuery, onClose, onRun} = props;
  const mark = visible && isMark(query);
  const sheet = useSheet();
  const {tokens} = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <SafeModal visible={visible} onRequestClose={onClose}>
      <Pressable feedback={false} style={[styles.scrim, sheet.scrim]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss command palette">
        <Pressable feedback={false} style={[styles.card, sheet.card]} onPress={() => undefined} accessible={false} accessibilityLabel="Command palette">
          <Text style={styles.title}>{mark ? 'Origin' : 'Command Palette'}</Text>
          <TextInput
            value={query}
            onChangeText={onQuery}
            onKeyPress={(e) => {
              if (e.nativeEvent.key === 'Escape') {
                onClose();
              }
            }}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Type a command"
            placeholderTextColor={tokens.placeholder}
            style={styles.input}
          />
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {mark ? (
              <>
                <Text style={styles.mark}>{markText()}</Text>
                <Pressable style={styles.row} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
                  <Text style={styles.label}>Close</Text>
                </Pressable>
              </>
            ) : visible
              ? filterCommands(query, paletteCommands()).map((cmd) => (
                  <Pressable
                    key={cmd.id}
                    style={styles.row}
                    onPress={() => onRun(cmd.id)}
                    accessibilityRole="button"
                    accessibilityLabel={cmd.title}
                  >
                    <Text style={styles.label}>{cmd.title}</Text>
                  </Pressable>
                ))
              : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </SafeModal>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    scrim: {flex: 1, justifyContent: 'flex-start', padding: z(16)},
    card: {backgroundColor: tokens.card, borderRadius: 6, padding: z(16), flexShrink: 1},
    title: {color: tokens.fg, fontWeight: '600', marginBottom: z(12), fontSize: z(14)},
    input: {
      backgroundColor: tokens.inputBg,
      borderWidth: tokens.fieldBorderWidth,
      borderColor: tokens.outline,
      color: tokens.fg,
      minHeight: tap,
      paddingHorizontal: z(10),
      borderRadius: 4,
      marginBottom: z(8),
    },
    list: {flexGrow: 0},
    row: {minHeight: tap, justifyContent: 'center', paddingHorizontal: z(16)},
    label: {color: tokens.fgSoft, fontSize: z(16)},
    mark: {color: tokens.fgDim, fontSize: z(15), lineHeight: z(22), paddingHorizontal: z(16), paddingVertical: z(8)},
  });
