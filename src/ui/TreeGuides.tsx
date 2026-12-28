/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Animated, StyleSheet, View} from 'react-native';
import {useChrome} from './shell/useChrome';
import {TREE} from './treeValues';
import type {TreeLines} from './useTreeLines';

/** The line of one open folder, down the whole view that holds its rows at `depth`. The active folder's line always shows. */
export function LevelGuide({depth, active, lines}: {depth: number; active: boolean; lines: TreeLines}) {
  const {tokens, z} = useChrome();
  if (lines.mode === 'none') {
    return null;
  }
  const place = [styles.rail, styles.thin, {left: guideX(depth, z)}];
  return active ? (
    <View testID="indent-guide" pointerEvents="none" style={[place, {backgroundColor: tokens.guide}]} />
  ) : (
    <Animated.View testID="indent-guide" pointerEvents="none" style={[place, {backgroundColor: tokens.guideDim, opacity: lines.others}]} />
  );
}

/** The menu's L connector at `x`: down the whole row (├), or to its middle for the `last` row (└), then across to `tickEnd`. */
export function MenuConnector({x, tickEnd, last}: {x: number; tickEnd: number; last: boolean}) {
  const {tokens} = useChrome();
  const color = {backgroundColor: tokens.guide};
  return (
    <>
      <View testID="indent-guide" pointerEvents="none" style={[styles.rail, color, {left: x}, last && styles.half]} />
      <View testID="guide-tick" pointerEvents="none" style={[styles.tick, color, {left: x, width: Math.max(0, tickEnd - x)}]} />
    </>
  );
}

const identity = (px: number) => px;

export function treePad(depth: number, z: (px: number) => number = identity): number {
  return z(12 + depth * TREE.indent);
}

/** The line of a folder whose rows are at `depth`: under the middle of that folder's arrow. */
export function guideX(depth: number, z: (px: number) => number = identity): number {
  return treePad(depth - 1, z) + z(TREE.twistie) / 2;
}

export const GUIDE_WIDTH = 2;

const styles = StyleSheet.create({
  rail: {position: 'absolute', top: 0, bottom: 0, width: GUIDE_WIDTH},
  thin: {width: TREE.lineWidth},
  half: {bottom: '50%'},
  tick: {position: 'absolute', top: '50%', height: GUIDE_WIDTH, marginTop: -GUIDE_WIDTH / 2},
});
