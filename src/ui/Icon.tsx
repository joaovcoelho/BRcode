/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import {CODICON, type IconName} from './icons';

/** A codicon glyph. Decorative: the parent button carries the accessibilityLabel. */
export function Icon({name, size = 24, color = '#cccccc'}: {name: IconName; size?: number; color?: string}) {
  return (
    <Text
      accessible={false}
      importantForAccessibility="no"
      allowFontScaling={false}
      style={[styles.glyph, {fontSize: size, lineHeight: size, color}]}
    >
      {String.fromCharCode(CODICON[name])}
    </Text>
  );
}

const styles = StyleSheet.create({glyph: {fontFamily: 'codicon'}});
