/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {forwardRef} from 'react';
import {TextInput as RNTextInput, type TextInputInstance, type TextInputProps} from 'react-native';

/** The app's text field: what the user types is what it holds. No keyboard corrects, capitalises or completes it. */
export const TextInput = forwardRef<TextInputInstance, TextInputProps>(function ExactTextInput(props, ref) {
  return (
    <RNTextInput
      ref={ref}
      // Android reads a hint only while the field is empty.
      accessibilityLabel={props.placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      spellCheck={false}
      // In landscape Android would cover the whole screen with the field.
      disableFullscreenUI
      // Android's plain keyboard: each key arrives by itself, never as a word in progress.
      keyboardType={props.secureTextEntry ? undefined : 'visible-password'}
      {...props}
    />
  );
});
