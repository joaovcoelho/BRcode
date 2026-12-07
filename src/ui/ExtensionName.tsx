/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {StyleSheet, Text, type TextProps} from 'react-native';
import {useThemeTokens} from './shell/useChrome';

/** An extension name, styled apart from BRcode text. */
export function ExtensionName({children, onColor, ...rest}: TextProps & {onColor?: boolean}) {
  const tokens = useThemeTokens();
  const color = onColor ? tokens.buttonFg : tokens.extName;
  return (
    <Text numberOfLines={1} ellipsizeMode="tail" {...rest} style={[styles.name, {color}, rest.style]}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  name: {fontWeight: '700'},
});
