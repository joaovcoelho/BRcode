/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {useStyles, type Chrome} from './shell/useChrome';

type Props = {
  onCreateFolder: () => void;
  onOpenFolder: () => void;
};

export function EmptyWorkspace({onCreateFolder, onOpenFolder}: Props) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.box}>
      <Text style={styles.mark}>BRcode</Text>
      <Text style={styles.title}>Start a workspace</Text>
      <Text style={styles.hint}>
        Create uses the system New folder control, then Use this folder.
      </Text>
      <Pressable
        onPress={onCreateFolder}
        style={styles.primary}
        accessibilityRole="button"
        accessibilityLabel="Create folder"
      >
        <Text style={styles.primaryLabel}>Create folder</Text>
      </Pressable>
      <Pressable
        onPress={onOpenFolder}
        style={styles.secondary}
        accessibilityRole="button"
        accessibilityLabel="Open folder"
      >
        <Text style={styles.secondaryLabel}>Open folder</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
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
    primary: {
      backgroundColor: tokens.buttonBg,
      minHeight: tap,
      paddingHorizontal: z(20),
      borderRadius: 4,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'stretch',
      marginBottom: z(12),
    },
    primaryLabel: {color: tokens.buttonFg, fontWeight: '600', fontSize: z(16)},
    secondary: {
      minHeight: tap,
      paddingHorizontal: z(20),
      borderRadius: 4,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'stretch',
      borderWidth: 1,
      borderColor: tokens.outline,
    },
    secondaryLabel: {color: tokens.fgDim, fontWeight: '600', fontSize: z(16)},
  });
