/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View} from 'react-native';
import {Button} from './Button';
import {useStyles, useThemeTokens, type Chrome} from './shell/useChrome';
import {box} from './shell/box';

type Props = {
  onCreateFolder: () => void;
  onOpenFolder: () => void;
};

export function EmptyWorkspace({onCreateFolder, onOpenFolder}: Props) {
  const styles = useStyles(makeStyles);
  const tokens = useThemeTokens();
  return (
    <View style={styles.box}>
      <Text style={styles.mark}>BRcode</Text>
      <Text style={styles.title}>Start a workspace</Text>
      <Text style={styles.hint}>
        Create uses the system New folder control, then Use this folder.
      </Text>
      <Button label="Create folder" onPress={onCreateFolder} style={styles.primary} />
      <Button label="Open folder" onPress={onOpenFolder} style={styles.stretch} plain ink={tokens.fgDim} faceStyle={styles.outline} />
    </View>
  );
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    box: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: tokens.bg,
      paddingHorizontal: z(28),
    },
    mark: {color: tokens.accent, fontSize: z(13), fontWeight: '700', letterSpacing: 1, marginBottom: z(12)},
    title: {color: tokens.fg, fontSize: z(22), fontWeight: '600', marginBottom: z(10)},
    hint: {color: tokens.fgMuted, fontSize: z(14), textAlign: 'center', marginBottom: z(28), lineHeight: z(20)},
    primary: {alignSelf: 'stretch', marginBottom: z(2)},
    stretch: {alignSelf: 'stretch'},
    outline: box(tokens),
  });
