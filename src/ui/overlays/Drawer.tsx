/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef, useState, type ReactNode} from 'react';
import {PanResponder, StyleSheet, View, useWindowDimensions} from 'react-native';
import {Pressable} from '../Pressable';
import {
  HANDLE_INSIDE,
  HANDLE_TOUCH_WIDTH,
  claimsHorizontal,
  clampDrawerWidth,
  closesDrawer,
  rememberDrawerWidth,
  sessionDrawerWidth,
  stepDrawerWidth,
} from './drawerGestures';
import {useStyles, type Chrome} from '../shell/useChrome';
import {useTouched} from '../shell/useTouched';

/**
 * Portrait sidebar drawer. Not a Modal: it overlays its parent (title bar down to the status
 * bar), so the activity bar below stays tappable and the root's safe-area padding applies (R10).
 * Hardware Back is handled by EditorShell's BackHandler (`backTarget` → 'drawer').
 * A left swipe closes it; the handle on its right edge only resizes it, for the rest of the session.
 */
export function Drawer(props: {open: boolean; /** Drawn as closed, with its pages kept. */ hidden?: boolean; onClose: () => void; children: ReactNode}) {
  const windowWidth = useWindowDimensions().width;
  const styles = useStyles(makeStyles);
  const {touched, touch} = useTouched();
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [, bump] = useState(0);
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

  const step = (direction: 1 | -1) => {
    rememberDrawerWidth(stepDrawerWidth(live.current.width, direction, live.current.windowWidth), live.current.windowWidth);
    bump(n => n + 1);
  };

  if (!props.open) {
    return null;
  }
  return (
    <View style={[styles.overlay, props.hidden && styles.hidden]}>
      <View style={styles.body} {...closer.panHandlers}>
        <View style={[styles.panel, {width}]}>{props.children}</View>
        <Pressable feedback={false} style={styles.scrim} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Dismiss sidebar" />
      </View>
      {/* Not inside the closing responder: a drag from the handle can only resize. */}
      <View
        style={[styles.handle, {left: width - HANDLE_INSIDE}]}
        accessibilityLabel="Resize sidebar"
        accessibilityRole="adjustable"
        accessibilityValue={{text: `${Math.round((width / windowWidth) * 100)}%`}}
        accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
        onAccessibilityAction={e => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        {...touch}
        {...resizer.panHandlers}>
        <View style={[styles.handleLine, touched && styles.touched]} />
      </View>
    </View>
  );
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    overlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10, elevation: 10},
    hidden: {opacity: 0},
    body: {flex: 1, flexDirection: 'row'},
    panel: {flexDirection: 'row', zIndex: 1},
    scrim: {flex: 1, backgroundColor: tokens.scrim},
    handle: {position: 'absolute', top: 0, bottom: 0, width: HANDLE_TOUCH_WIDTH, zIndex: 2},
    handleLine: {width: 2, flex: 1, backgroundColor: tokens.grip},
    touched: {backgroundColor: tokens.accent},
  });
