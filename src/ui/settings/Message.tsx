/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import {useStyles, type Chrome} from '../shell/useChrome';

/** A bad value, a failed save or a deprecation, after VS Code's validation message box. */
export function Message({text}: {text: string}) {
  const styles = useStyles(makeStyles);
  return <Text style={styles.message}>{text}</Text>;
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    message: {
      backgroundColor: tokens.errorBg,
      color: tokens.messageFg,
      borderWidth: 1,
      borderColor: tokens.messageBorder,
      paddingHorizontal: z(8),
      paddingVertical: z(4),
      fontSize: z(13),
    },
  });
