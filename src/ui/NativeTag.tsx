/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import {useStyles, type Chrome} from './shell/useChrome';

export const NATIVE_TAG = 'Needs native program';

/** Play edition: beside an extension that needs a native program. The row's label says it too. */
export function NativeTag() {
  const styles = useStyles(makeStyles);
  return <Text style={styles.tag}>{NATIVE_TAG}</Text>;
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    tag: {alignSelf: 'flex-start', color: tokens.fgDim, fontSize: z(11), backgroundColor: tokens.hover, paddingHorizontal: 4},
  });
