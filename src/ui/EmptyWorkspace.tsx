/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, View} from 'react-native';

type Props = {
  onCreateFolder: () => void;
  onOpenFolder: () => void;
};

export function EmptyWorkspace({onCreateFolder, onOpenFolder}: Props) {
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

const styles = StyleSheet.create({
  box: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1e1e1e',
    paddingHorizontal: 28,
  },
  mark: {color: '#007acc', fontSize: 13, fontWeight: '700', letterSpacing: 1, marginBottom: 12},
  title: {color: '#fff', fontSize: 22, fontWeight: '600', marginBottom: 10},
  hint: {color: '#9d9d9d', fontSize: 14, textAlign: 'center', marginBottom: 28, lineHeight: 20},
  primary: {
    backgroundColor: '#007acc',
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    marginBottom: 12,
  },
  primaryLabel: {color: '#fff', fontWeight: '600', fontSize: 16},
  secondary: {
    minHeight: 44,
    paddingHorizontal: 20,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    borderWidth: 1,
    borderColor: '#3c3c3c',
  },
  secondaryLabel: {color: '#ccc', fontWeight: '600', fontSize: 16},
});
