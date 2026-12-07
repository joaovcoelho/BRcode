/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React from 'react';
import {ScrollView, StyleSheet, Text} from 'react-native';
import {Pressable} from './Pressable';
import {EXTRA_KEYS_HEIGHT} from './layout';
import {useStyles, type Chrome} from './shell/useChrome';

/** `key` is a DOM KeyboardEvent.key name, sent as the C-EDITOR `{type:'key', key}` message. */
export type ExtraKey = {key: string; label: string; a11y: string};

export type ExtraKeysMode = 'editor' | 'terminal';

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

/** Terminal mode: `Ctrl` is sticky (applies to the next typed letter); the rest write PTY bytes. */
export const TERMINAL_KEYS: readonly ExtraKey[] = [
  {key: 'Ctrl', label: 'Ctrl', a11y: 'Control, applies to next key'},
  {key: '^C', label: '^C', a11y: 'Interrupt'},
  {key: '^D', label: '^D', a11y: 'End of input'},
  {key: 'Escape', label: 'Esc', a11y: 'Escape'},
  {key: 'Tab', label: 'Tab', a11y: 'Tab'},
  {key: 'ArrowLeft', label: '←', a11y: 'Left arrow'},
  {key: 'ArrowUp', label: '↑', a11y: 'Up arrow'},
  {key: 'ArrowDown', label: '↓', a11y: 'Down arrow'},
  {key: 'ArrowRight', label: '→', a11y: 'Right arrow'},
  ...(['|', '/', '-', '~', '&', '>'] as const).map(key => ({key, label: key, a11y: key})),
];

const TERMINAL_BYTES: {[key: string]: string} = {
  '^C': '\x03',
  '^D': '\x04',
  Escape: '\x1b',
  Tab: '\t',
  ArrowUp: '\x1b[A',
  ArrowDown: '\x1b[B',
  ArrowRight: '\x1b[C',
  ArrowLeft: '\x1b[D',
};

/** Bytes a terminal-mode key writes to the PTY; `ctrl` maps a letter to its control byte. */
export function terminalKeyBytes(key: string, ctrl = false): string {
  if (ctrl && /^[a-z]$/i.test(key)) {
    return String.fromCharCode(key.toUpperCase().charCodeAt(0) - 64);
  }
  return TERMINAL_BYTES[key] ?? key;
}

const KEYS: Record<ExtraKeysMode, readonly ExtraKey[]> = {
  editor: EDITOR_KEYS,
  terminal: TERMINAL_KEYS,
};

type Props = {
  mode: ExtraKeysMode;
  keyboardHeight: number;
  /** The target (Monaco's text input) holds focus; the row is useless otherwise. */
  focused: boolean;
  onKey: (key: string) => void;
  /** Terminal mode: sticky Ctrl is armed. */
  ctrlActive?: boolean;
};

/** Coding keys directly above the soft keyboard (R6). Taps never take focus from the WebView. */
export function ExtraKeys({mode, keyboardHeight, focused, onKey, ctrlActive}: Props) {
  const styles = useStyles(makeStyles);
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
          accessibilityState={k.key === 'Ctrl' ? {selected: !!ctrlActive} : undefined}
          onPress={() => onKey(k.key)}
          style={({pressed}) => [
            styles.key,
            (pressed || (k.key === 'Ctrl' && ctrlActive)) && styles.pressed,
          ]}
        >
          <Text style={styles.label}>{k.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    row: {
      flexGrow: 0,
      height: EXTRA_KEYS_HEIGHT,
      backgroundColor: tokens.sidebar,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.outline,
    },
    key: {
      minWidth: tap,
      height: EXTRA_KEYS_HEIGHT,
      paddingHorizontal: z(8),
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: {backgroundColor: tokens.selection},
    label: {color: tokens.fgDim, fontSize: z(16), fontFamily: 'monospace'},
  });
