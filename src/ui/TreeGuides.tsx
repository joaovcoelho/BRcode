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

const styles = StyleSheet.create({
  rail: {position: 'absolute', top: 0, bottom: 0, width: 1},
  half: {bottom: '50%'},
  tick: {position: 'absolute', top: '50%', height: 1},
});
