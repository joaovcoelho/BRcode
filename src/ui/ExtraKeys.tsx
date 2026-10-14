/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import {Pressable, ScrollView, StyleSheet, Text} from 'react-native';
import {EXTRA_KEYS_HEIGHT} from './layout';

/** `key` is a DOM KeyboardEvent.key name, sent as the C-EDITOR `{type:'key', key}` message. */
export type ExtraKey = {key: string; label: string; a11y: string};

// U9 adds 'terminal' (Ctrl, ^C, ^D, escape sequences).
export type ExtraKeysMode = 'editor';

export const EDITOR_KEYS: readonly ExtraKey[] = [
  {key: 'Escape', label: 'Esc', a11y: 'Escape'},
  {key: 'Tab', label: 'Tab', a11y: 'Tab'},
  {key: 'ArrowLeft', label: '←', a11y: 'Left arrow'},
  {key: 'ArrowUp', label: '↑', a11y: 'Up arrow'},
  {key: 'ArrowDown', label: '↓', a11y: 'Down arrow'},
  {key: 'ArrowRight', label: '→', a11y: 'Right arrow'},
  ...(
    [
      ['{', 'Open brace'],
      ['}', 'Close brace'],
      ['(', 'Open parenthesis'],
      [')', 'Close parenthesis'],
      ['[', 'Open bracket'],
      [']', 'Close bracket'],
      ['<', 'Less than'],
      ['>', 'Greater than'],
      [';', 'Semicolon'],
      [':', 'Colon'],
      ['"', 'Double quote'],
      ["'", 'Single quote'],
      ['=', 'Equals'],
      ['/', 'Slash'],
      ['\\', 'Backslash'],
      ['|', 'Pipe'],
      ['&', 'Ampersand'],
      ['_', 'Underscore'],
      ['-', 'Hyphen'],
    ] as const
  ).map(([key, a11y]) => ({key, label: key, a11y})),
];

const KEYS: Record<ExtraKeysMode, readonly ExtraKey[]> = {editor: EDITOR_KEYS};

type Props = {
  mode: ExtraKeysMode;
  keyboardHeight: number;
  /** The target (Monaco's text input) holds focus; the row is useless otherwise. */
  focused: boolean;
  onKey: (key: string) => void;
};

/** Coding keys directly above the soft keyboard (R6). Taps never take focus from the WebView. */
export function ExtraKeys({mode, keyboardHeight, focused, onKey}: Props) {
  if (!(keyboardHeight > 0) || !focused) {
    return null;
  }
  return (
    <ScrollView
      testID="extra-keys"
      horizontal
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      style={styles.row}
    >
      {KEYS[mode].map(k => (
        <Pressable
          key={k.key}
          focusable={false}
          accessibilityRole="button"
          accessibilityLabel={k.a11y}
          onPress={() => onKey(k.key)}
          style={({pressed}) => [styles.key, pressed && styles.pressed]}
        >
          <Text style={styles.label}>{k.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    flexGrow: 0,
    height: EXTRA_KEYS_HEIGHT,
    backgroundColor: '#252526',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#3c3c3c',
  },
  key: {
    minWidth: 44,
    height: EXTRA_KEYS_HEIGHT,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {backgroundColor: '#094771'},
  label: {color: '#cccccc', fontSize: 16, fontFamily: 'monospace'},
});
