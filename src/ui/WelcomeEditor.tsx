/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {useStyles, type Chrome} from './shell/useChrome';

type Props = {
  onOpenFile: () => void;
  onQuickOpen: () => void;
  onNewFile: () => void;
};

// Shown instead of Monaco when no file is open (R8): nothing here accepts typing.
export function WelcomeEditor({onOpenFile, onQuickOpen, onNewFile}: Props) {
  const styles = useStyles(makeStyles);
  const actions: Array<[string, () => void]> = [
    ['Open File…', onOpenFile],
    ['Go to File…', onQuickOpen],
    ['New File', onNewFile],
  ];
  return (
    <View testID="welcome-editor" style={styles.box}>
      <Text style={styles.title}>No file open</Text>
      {actions.map(([label, onPress]) => (
        <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.action}>
          <Text style={styles.label}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    box: {flex: 1, justifyContent: 'center', backgroundColor: tokens.bg, paddingHorizontal: z(28)},
    title: {color: tokens.fgDim, fontSize: z(18), fontWeight: '600', marginBottom: z(16)},
    action: {minHeight: tap, justifyContent: 'center'},
    label: {color: tokens.link, fontSize: z(16)},
  });
