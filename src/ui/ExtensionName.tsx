/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {StyleSheet, Text, type TextProps} from 'react-native';

/** An extension name, styled apart from BRcode text. */
export function ExtensionName({children, onColor, ...rest}: TextProps & {onColor?: boolean}) {
  return (
    <Text numberOfLines={1} ellipsizeMode="tail" {...rest} style={[styles.name, onColor ? styles.onColor : null, rest.style]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  name: {color: '#4fc1ff', fontWeight: '700'},
  onColor: {color: '#ffffff', textDecorationLine: 'underline'},
});
