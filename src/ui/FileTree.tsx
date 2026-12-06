/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {FileEntryDTO} from '../host/files';
import {EXPLORER_HEADER} from './explorer';
import {Icon} from './Icon';
import type {IconName} from './icons';

export function treePad(depth: number): number {
  return 12 + depth * 12;
}

type Props = {
  entries: Array<FileEntryDTO>;
  expanded: Record<string, boolean>;
  childrenByUri: Record<string, Array<FileEntryDTO>>;
  onOpenFile: (entry: FileEntryDTO) => void;
  onOpenDir: (entry: FileEntryDTO) => void;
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
              accessibilityRole="button"
              accessibilityLabel={entry.name}
              accessibilityState={entry.type === 'directory' ? {expanded: open} : undefined}
              style={[styles.row, {paddingLeft: treePad(depth)}]}>
              {entry.type === 'directory' ? (
                <>
                  <Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} />
                  <Icon name={open ? 'folder-opened' : 'folder'} size={16} />
                </>
              ) : (
                <>
                  <View style={styles.chevronGap} />
                  <Icon name="file" size={16} />
                </>
              )}
              <Text style={styles.label} numberOfLines={1}>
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

type ExplorerActionsProps = {
  onNew: (kind: 'file' | 'folder') => void;
  onRefresh: () => void;
  onCollapse: () => void;
};

/** Explorer title actions, VS Code order: new file, new folder, refresh, collapse. */
export function ExplorerActions({onNew, onRefresh, onCollapse}: ExplorerActionsProps) {
  const actions: Array<[string, IconName, string, () => void]> = [
    [EXPLORER_HEADER.newFile, 'new-file', 'New File', () => onNew('file')],
    [EXPLORER_HEADER.newFolder, 'new-folder', 'New Folder', () => onNew('folder')],
    [EXPLORER_HEADER.refresh, 'refresh', 'Refresh Explorer', onRefresh],
    [EXPLORER_HEADER.collapse, 'collapse-all', 'Collapse Folders', onCollapse],
  ];
  return (
    <View style={styles.actions}>
      {actions.map(([testID, icon, label, onPress]) => (
        <Pressable
          key={testID}
          testID={testID}
          onPress={onPress}
          style={styles.action}
          accessibilityRole="button"
          accessibilityLabel={label}
        >
          <Icon name={icon} size={20} />
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: 12, gap: 6},
  chevronGap: {width: 16},
  label: {color: '#ccc', fontSize: 16, flexShrink: 1},
  actions: {flexDirection: 'row', alignItems: 'center'},
  action: {minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center'},
});
