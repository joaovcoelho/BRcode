/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {ReactNode} from 'react';
import {Pressable, StyleSheet, View} from 'react-native';

/**
 * Portrait sidebar drawer. Not a Modal: it overlays its parent (title bar down to the status
 * bar), so the activity bar below stays tappable and the root's safe-area padding applies (R10).
 * Hardware Back is handled by EditorShell's BackHandler (`backTarget` → 'drawer').
 */
export function Drawer(props: {open: boolean; onClose: () => void; children: ReactNode}) {
  if (!props.open) {
    return null;
  }
  return (
    <View style={styles.overlay}>
      {props.children}
      <Pressable style={styles.scrim} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Dismiss sidebar" />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', zIndex: 10, elevation: 10},
  scrim: {flex: 1, backgroundColor: '#0008'},
});
