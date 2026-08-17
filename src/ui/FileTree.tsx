/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {FileEntry} from '../services/vscode-types';

type Props = {
  entries: Array<FileEntry>;
  expanded: Record<string, boolean>;
  childrenByUri: Record<string, Array<FileEntry>>;
  onOpenFile: (entry: FileEntry) => void;
  onOpenDir: (entry: FileEntry) => void;
  depth?: number;
};

export function FileTree({
  entries,
  expanded,
  childrenByUri,
  onOpenFile,
  onOpenDir,
  depth = 0,
}: Props) {
  return (
    <View>
      {entries.map(entry => {
        const open = Boolean(expanded[entry.uri]);
        return (
          <View key={entry.uri}>
            <Pressable
              onPress={() => (entry.type === 'directory' ? onOpenDir(entry) : onOpenFile(entry))}
              style={[styles.row, {paddingLeft: 12 + depth * 12}]}>
              <Text style={styles.label}>
                {entry.type === 'directory' ? (open ? '▾ ' : '▸ ') : '  '}
                {entry.name}
              </Text>
            </Pressable>
            {entry.type === 'directory' && open && childrenByUri[entry.uri] ? (
              <FileTree
                entries={childrenByUri[entry.uri]}
                expanded={expanded}
                childrenByUri={childrenByUri}
                onOpenFile={onOpenFile}
                onOpenDir={onOpenDir}
                depth={depth + 1}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {paddingVertical: 8, paddingHorizontal: 12},
  label: {color: '#eee', fontSize: 16},
});
