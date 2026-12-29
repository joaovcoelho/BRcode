/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import type {ReactNode} from 'react';
import {StyleSheet, View} from 'react-native';

/** The rail and docked sidebar beside the main column. The column keeps its place in the tree, so a rotation never remounts it. */
export function WorkbenchFrame({beside, children}: {beside: ReactNode; children: ReactNode}) {
  return (
    <View style={beside ? styles.row : styles.column}>
      {beside}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flex: 1, flexDirection: 'row'},
  column: {flex: 1},
});
