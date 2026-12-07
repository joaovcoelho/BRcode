/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef, useState, type ReactNode} from 'react';
import {PanResponder, Pressable, StyleSheet, View, useWindowDimensions} from 'react-native';
import {
  HANDLE_TOUCH_WIDTH,
  claimsHorizontal,
  clampDrawerWidth,
  closesDrawer,
  rememberDrawerWidth,
  sessionDrawerWidth,
} from './drawerGestures';

/**
 * Portrait sidebar drawer. Not a Modal: it overlays its parent (title bar down to the status
 * bar), so the activity bar below stays tappable and the root's safe-area padding applies (R10).
 * Hardware Back is handled by EditorShell's BackHandler (`backTarget` → 'drawer').
 * A left swipe closes it; the handle on its right edge resizes it for the rest of the session.
 */
export function Drawer(props: {open: boolean; onClose: () => void; children: ReactNode}) {
  const windowWidth = useWindowDimensions().width;
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const width = dragWidth ?? sessionDrawerWidth(windowWidth);
  const live = useRef({onClose: props.onClose, width, windowWidth});
  live.current = {onClose: props.onClose, width, windowWidth};
  const startWidth = useRef(0);

  const closer = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => claimsHorizontal(g.dx, g.dy),
      onPanResponderRelease: (_e, g) => {
        if (closesDrawer(g.dx)) {
          live.current.onClose();
        }
      },
    }),
  ).current;

  const resizer = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => claimsHorizontal(g.dx, g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startWidth.current = live.current.width;
      },
      onPanResponderMove: (_e, g) =>
        setDragWidth(clampDrawerWidth(startWidth.current + g.dx, live.current.windowWidth)),
      onPanResponderEnd: (_e, g) => {
        rememberDrawerWidth(startWidth.current + g.dx, live.current.windowWidth);
        setDragWidth(null);
      },
    }),
  ).current;

  if (!props.open) {
    return null;
  }
  return (
    <View style={styles.overlay} {...closer.panHandlers}>
      <View style={[styles.panel, {width}]}>
        {props.children}
        <View
          style={styles.handle}
          accessibilityLabel="Resize sidebar"
          accessibilityRole="adjustable"
          {...resizer.panHandlers}>
          <View style={styles.handleLine} />
        </View>
      </View>
      <Pressable style={styles.scrim} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Dismiss sidebar" />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', zIndex: 10, elevation: 10},
  panel: {flexDirection: 'row', zIndex: 1},
  scrim: {flex: 1, backgroundColor: '#0008'},
  handle: {position: 'absolute', top: 0, bottom: 0, right: -HANDLE_TOUCH_WIDTH, width: HANDLE_TOUCH_WIDTH},
  handleLine: {width: 2, flex: 1, backgroundColor: '#5a5a5a'},
});
