/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, View} from 'react-native';
import {useChrome} from './shell/useChrome';

/**
 * Tree lines of one row: a rail at each `rails` x (an ancestor level with more rows below), and the L connector
 * at `x` to this row: down the whole row (├), or to its middle for the `last` row (└), then across to `tickEnd`.
 */
/** Rails for open ancestors, then an L to this row: the tick runs to the row's chevron, or to its icon when it has none. */
export function TreeGuides({rails, x, tickEnd, last}: {rails: number[]; x: number; tickEnd: number; last: boolean}) {
  const {tokens} = useChrome();
  const color = {backgroundColor: tokens.guide};
  return (
    <>
      {rails.map(rail => (
        <View key={rail} testID="indent-guide" pointerEvents="none" style={[styles.rail, color, {left: rail}]} />
      ))}
      <View testID="indent-guide" pointerEvents="none" style={[styles.rail, color, {left: x}, last && styles.half]} />
      <View testID="guide-tick" pointerEvents="none" style={[styles.tick, color, {left: x, width: Math.max(0, tickEnd - x)}]} />
    </>
  );
}

export const CHEVRON_SIZE = 16;

const identity = (px: number) => px;

// Wider than VS Code's 8 px so the L connector to each child shows on a phone.
const INDENT = 16;

export function treePad(depth: number, z: (px: number) => number = identity): number {
  return z(12 + depth * INDENT);
}

/** One guide per ancestor level, centred under that level's chevron. */
export function guideXs(depth: number, z: (px: number) => number = identity): number[] {
  return Array.from({length: depth}, (_, level) => treePad(level, z) + z(CHEVRON_SIZE) / 2);
}

// 2 dp: 1 dp read as too faint on a phone.
export const GUIDE_WIDTH = 2;

const styles = StyleSheet.create({
  rail: {position: 'absolute', top: 0, bottom: 0, width: GUIDE_WIDTH},
  half: {bottom: '50%'},
  tick: {position: 'absolute', top: '50%', height: GUIDE_WIDTH, marginTop: -GUIDE_WIDTH / 2},
});
