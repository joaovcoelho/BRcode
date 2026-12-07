/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useRef} from 'react';
import {PanResponder, StyleSheet, View} from 'react-native';
import {STATUS_BAR_HEIGHT} from '../layout';
import {EDGE_STRIP_WIDTH, claimsHorizontal, opensDrawer} from './drawerGestures';

/** Title bar (48) plus editor tab strip (40): the strip starts below them so tab scrolling is not captured. */
export const EDGE_SWIPE_TOP = 88;

/**
 * Invisible strip on the left edge of the editor: a rightward drag opens the portrait drawer.
 * `panelExtent` is the height of the open panel (handle included), 0 when shut.
 */
export function EdgeSwipe(props: {enabled: boolean; panelExtent: number; onOpen: () => void}) {
  const onOpen = useRef(props.onOpen);
  onOpen.current = props.onOpen;
  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => claimsHorizontal(g.dx, g.dy),
      onPanResponderRelease: (_e, g) => {
        if (opensDrawer(g.dx)) {
          onOpen.current();
        }
      },
    }),
  ).current;
  if (!props.enabled) {
    return null;
  }
  return (
    <View
      testID="edge-swipe"
      style={[styles.strip, {bottom: STATUS_BAR_HEIGHT + props.panelExtent}]}
      {...responder.panHandlers}
    />
  );
}

const styles = StyleSheet.create({
  strip: {position: 'absolute', top: EDGE_SWIPE_TOP, left: 0, width: EDGE_STRIP_WIDTH},
});
