/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet} from 'react-native';
import type {ChromeTokens} from '../../host/themes';
import {Icon} from '../Icon';
import {STATUS_BAR_HEIGHT} from '../layout';
import {Pressable} from '../Pressable';
import {openRemoteList} from './actions';

export const REMOTE_BUTTON_WIDTH = 48;

/** VS Code's remote indicator: 48 dp high for touch, drawn inside the 24 dp status bar. */
export function RemoteButton({tokens}: {tokens: ChromeTokens}) {
  return (
    <Pressable style={styles.button} onPress={() => void openRemoteList()} accessibilityRole="button" accessibilityLabel="Open a Remote Window">
      <Icon name="remote" size={16} color={tokens.statusFg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    width: REMOTE_BUTTON_WIDTH,
    height: 48,
    paddingBottom: (STATUS_BAR_HEIGHT - 16) / 2,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
});
