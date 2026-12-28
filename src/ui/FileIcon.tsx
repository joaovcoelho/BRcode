/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View} from 'react-native';
import {themeOf} from '../host/themes';
import {fileIcon} from './fileIcons';
import {useChrome} from './shell/useChrome';
import {TREE} from './treeValues';

/** VS Code's icon for a file name or path. Decorative: the row carries the label. `bar`: inside a fixed-height bar. */
export function FileIcon({name, bar}: {name: string; bar?: boolean}) {
  const chrome = useChrome();
  const {themeId, tokens} = chrome;
  const z = bar ? chrome.zb : chrome.z;
  // As in VS Code, only the light themes have light icons; light high contrast keeps the dark ones.
  const {glyph, color} = fileIcon(name, themeOf(themeId).type === 'light');
  const size = z(GLYPH);
  return (
    <View style={[styles.box, {width: z(TREE.twistie), height: size}]}>
      <Text accessible={false} importantForAccessibility="no" allowFontScaling={false} style={[styles.glyph, {width: size, fontSize: size, lineHeight: size, color: color ?? tokens.fg}]}>
        {glyph}
      </Text>
    </View>
  );
}

// Seti draws small inside its square: VS Code sets the font at 150% of the text, here 16 sp.
const GLYPH = 24;

const styles = StyleSheet.create({
  box: {alignItems: 'center', justifyContent: 'center'},
  glyph: {fontFamily: 'seti', textAlign: 'center'},
});
