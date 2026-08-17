/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, View} from 'react-native';

type Props = {
  onOpenFolder: () => void;
};

export function EmptyWorkspace({onOpenFolder}: Props) {
  return (
    <View style={styles.box}>
      <Text style={styles.title}>Open a folder</Text>
      <Pressable onPress={onOpenFolder} style={styles.btn}>
        <Text style={styles.btnLabel}>Open folder</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#111'},
  title: {color: '#fff', fontSize: 20, marginBottom: 16},
  btn: {backgroundColor: '#2b6', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 6},
  btnLabel: {color: '#111', fontWeight: '600'},
});
