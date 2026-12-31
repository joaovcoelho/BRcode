/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {forwardRef, useEffect, useState} from 'react';
import {TextInput as RNTextInput, type TextInputInstance, type TextInputProps} from 'react-native';
import {expectKeyboard, isSuppressed, lift, physicalTap, useSuppressed} from './keyboard/physical';

const PROPS_MS = 50;

/** The app's text field: what the user types is what it holds. No keyboard corrects, capitalises or completes it. */
export const TextInput = forwardRef<TextInputInstance, TextInputProps>(function ExactTextInput(props, ref) {
  const suppressed = useSuppressed();
  const [field] = useState(() => ({}));
  const [asked, setAsked] = useState(0);
  // The focused field reads showSoftInputOnFocus again only on a new focus, and React Native runs a focus
  // before the props of the same frame.
  useEffect(() => {
    if (asked) {
      const timer = setTimeout(() => {
        const focused = RNTextInput.State.currentlyFocusedInput();
        focused?.blur();
        focused?.focus();
      }, PROPS_MS);
      return () => clearTimeout(timer);
    }
  }, [asked]);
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
      {...(suppressed && {showSoftInputOnFocus: false})}
      onPressIn={event => {
        if (!isSuppressed()) {
          expectKeyboard();
        } else if (physicalTap(field, event.nativeEvent.pageX, event.nativeEvent.pageY)) {
          lift();
          expectKeyboard(true);
          setAsked(n => n + 1);
        }
        props.onPressIn?.(event);
      }}
    />
  );
});
