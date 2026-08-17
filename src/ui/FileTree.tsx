/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {FileEntry} from '../services/vscode-types';

type Props = {
  entries: Array<FileEntry>;
  onOpenFile: (entry: FileEntry) => void;
  onOpenDir: (entry: FileEntry) => void;
};

export function FileTree({entries, onOpenFile, onOpenDir}: Props) {
  return (
    <View>
      {entries.map(entry => (
        <Pressable
          key={entry.uri}
          onPress={() => (entry.type === 'directory' ? onOpenDir(entry) : onOpenFile(entry))}
          style={styles.row}>
          <Text style={styles.label}>
            {entry.type === 'directory' ? '▸ ' : '  '}
            {entry.name}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {paddingVertical: 8, paddingHorizontal: 12},
  label: {color: '#eee', fontSize: 16},
});
