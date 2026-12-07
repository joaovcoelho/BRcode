/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {Pressable, StyleSheet, Text, View, type HostInstance} from 'react-native';
import {getConfiguration, onConfigurationChange} from '../host/configuration';
import type {FileEntryDTO} from '../host/files';
import {EXPLORER_HEADER} from './explorer';
import {Icon} from './Icon';
import type {IconName} from './icons';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

export const INDENT_GUIDES_SETTING = 'workbench.tree.renderIndentGuides';
const CHEVRON_SIZE = 16;

const identity = (px: number) => px;

export function treePad(depth: number, z: (px: number) => number = identity): number {
  return z(12 + depth * 12);
}

/** One guide per ancestor level, centred under that level's chevron. */
export function guideXs(depth: number, z: (px: number) => number = identity): number[] {
  return Array.from({length: depth}, (_, level) => treePad(level, z) + z(CHEVRON_SIZE) / 2);
}

/** Touch has no hover, so `onHover` draws like `always`; only `none` hides the guides. */
export function guidesVisible(setting: unknown): boolean {
  return setting !== 'none';
}

type Guides = {visible: boolean};

function readGuides(): Guides {
  try {
    return {visible: guidesVisible(getConfiguration(INDENT_GUIDES_SETTING))};
  } catch {
    return {visible: true};
  }
}

function useGuides(): Guides {
  const [guides, setGuides] = useState(readGuides);
  useEffect(() => onConfigurationChange(() => setGuides(readGuides())), []);
  return guides;
}

type Props = {
  entries: Array<FileEntryDTO>;
  expanded: Record<string, boolean>;
  childrenByUri: Record<string, Array<FileEntryDTO>>;
  onOpenFile: (entry: FileEntryDTO) => void;
  onOpenDir: (entry: FileEntryDTO) => void;
  /** Row to bring into view: its node goes to `onReveal` once the row is mounted. */
  revealUri?: string | null;
  onReveal?: (row: HostInstance) => void;
  depth?: number;
};

export function FileTree(props: Props) {
  return <TreeLevel {...props} guides={useGuides()} />;
}

function TreeLevel({
  entries,
  expanded,
  childrenByUri,
  onOpenFile,
  onOpenDir,
  revealUri,
  onReveal,
  depth = 0,
  guides,
}: Props & {guides: Guides}) {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const xs = guides.visible ? guideXs(depth, z) : [];
  return (
    <View>
      {entries.map(entry => {
        const open = Boolean(expanded[entry.uri]);
        return (
          <View key={entry.uri}>
            <Pressable
              ref={
                revealUri && entry.uri === revealUri
                  ? (row: HostInstance | null) => {
                      if (row) {
                        onReveal?.(row);
                      }
                    }
                  : undefined
              }
              onPress={() => (entry.type === 'directory' ? onOpenDir(entry) : onOpenFile(entry))}
              accessibilityRole="button"
              accessibilityLabel={entry.name}
              accessibilityState={entry.type === 'directory' ? {expanded: open} : undefined}
              style={[styles.row, {paddingLeft: treePad(depth, z)}]}>
              {xs.map(x => (
                <View key={x} testID="indent-guide" style={[styles.guide, {left: x, backgroundColor: tokens.guide}]} />
              ))}
              {entry.type === 'directory' ? (
                <>
                  <Icon name={open ? 'chevron-down' : 'chevron-right'} size={z(CHEVRON_SIZE)} />
                  <Icon name={open ? 'folder-opened' : 'folder'} size={z(CHEVRON_SIZE)} />
                </>
              ) : (
                <>
                  <View style={styles.chevronGap} />
                  <Icon name="file" size={z(CHEVRON_SIZE)} />
                </>
              )}
              <Text style={styles.label} numberOfLines={1}>
                {entry.name}
              </Text>
            </Pressable>
            {entry.type === 'directory' && open && childrenByUri[entry.uri] ? (
              <TreeLevel
                entries={childrenByUri[entry.uri]}
                expanded={expanded}
                childrenByUri={childrenByUri}
                onOpenFile={onOpenFile}
                onOpenDir={onOpenDir}
                revealUri={revealUri}
                onReveal={onReveal}
                depth={depth + 1}
                guides={guides}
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
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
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
          <Icon name={icon} size={z(20)} />
        </Pressable>
      ))}
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    row: {flexDirection: 'row', alignItems: 'center', minHeight: tap, paddingRight: z(12), gap: z(6)},
    chevronGap: {width: z(CHEVRON_SIZE)},
    guide: {position: 'absolute', top: 0, bottom: 0, width: 1},
    label: {color: tokens.fgDim, fontSize: z(16), flexShrink: 1},
    actions: {flexDirection: 'row', alignItems: 'center'},
    action: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
  });
