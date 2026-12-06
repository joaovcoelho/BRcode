/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, ScrollView, StyleSheet, Text, TextInput} from 'react-native';
import {filterCommands, paletteCommands} from '../commands';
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
  return (
    <SafeModal visible={visible} onRequestClose={onClose}>
      <Pressable style={[styles.scrim, sheet.scrim]} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss command palette">
        <Pressable style={[styles.card, sheet.card]} onPress={() => undefined} accessible={false} accessibilityLabel="Command palette">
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
            placeholderTextColor="#777"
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

const styles = StyleSheet.create({
  scrim: {flex: 1, justifyContent: 'flex-start', padding: 16},
  card: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 16, flexShrink: 1},
  title: {color: '#fff', fontWeight: '600', marginBottom: 12},
  input: {
    backgroundColor: '#1e1e1e',
    color: '#fff',
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 4,
    marginBottom: 8,
  },
  list: {flexGrow: 0},
  row: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 16},
  label: {color: '#eee', fontSize: 16},
  mark: {color: '#ccc', fontSize: 15, lineHeight: 22, paddingHorizontal: 16, paddingVertical: 8},
});
