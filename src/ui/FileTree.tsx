/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState} from 'react';
import {StyleSheet, Text, View, type GestureResponderEvent, type HostInstance} from 'react-native';
import {Pressable} from './Pressable';
import {getConfiguration, onConfigurationChange} from '../host/configuration';
import type {FileEntryDTO} from '../host/files';
import {EXPLORER_HEADER} from './explorer';
import {Icon} from './Icon';
import type {IconName} from './icons';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {TreeGuides} from './TreeGuides';

export const INDENT_GUIDES_SETTING = 'workbench.tree.renderIndentGuides';
const CHEVRON_SIZE = 16;

const identity = (px: number) => px;

// Wider than VS Code's 8 px so the L connector to each child shows on a phone.
const INDENT = 16;

export function treePad(depth: number, z: (px: number) => number = identity): number {
  return z(12 + depth * INDENT);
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
  /** Long press on a row, with the folder that lists it (`rootUri` for top-level rows). */
  onLongPress?: (entry: FileEntryDTO, parentUri: string, event: GestureResponderEvent) => void;
  rootUri?: string;
  drag?: TreeDrag;
};

/** Long press and drag: rows report where they are, the held row lifts, the folder under the finger lights up. */
export type TreeDrag = {
  register: (uri: string, row: HostInstance | null, entry: FileEntryDTO, parentUri: string) => void;
  onPressOut: () => void;
  lifted: string | null;
  target: string | null;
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
  rails = [],
  onLongPress,
  rootUri = '',
  drag,
}: Props & {guides: Guides; rails?: boolean[]}) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  const xs = guides.visible ? guideXs(depth, z) : [];
  return (
    <View>
      {entries.map((entry, index) => {
        const open = Boolean(expanded[entry.uri]);
        const last = index === entries.length - 1;
        return (
          <View key={entry.uri}>
            <Pressable
              ref={
                revealUri === entry.uri || drag
                  ? (row: HostInstance | null) => {
                      drag?.register(entry.uri, row, entry, rootUri);
                      if (row && revealUri === entry.uri) {
                        onReveal?.(row);
                      }
                    }
                  : undefined
              }
              onPressOut={drag?.onPressOut}
              onPress={() => (entry.type === 'directory' ? onOpenDir(entry) : onOpenFile(entry))}
              onLongPress={onLongPress ? event => onLongPress(entry, rootUri, event) : undefined}
              accessibilityActions={onLongPress ? [{name: 'longpress', label: 'File actions'}] : undefined}
              onAccessibilityAction={onLongPress ? event => onLongPress(entry, rootUri, event as unknown as GestureResponderEvent) : undefined}
              accessibilityRole="button"
              accessibilityLabel={entry.name}
              accessibilityState={entry.type === 'directory' ? {expanded: open} : undefined}
              style={({pressed}) => [
                styles.row,
                {paddingLeft: treePad(depth, z)},
                pressed && styles.pressed,
                drag?.lifted === entry.uri && styles.lifted,
                drag?.target === entry.uri && styles.dropTarget,
              ]}>
              {depth > 0 && xs.length ? (
                <TreeGuides
                  rails={xs.slice(0, -1).filter((_, level) => rails[level + 1])}
                  x={xs[depth - 1]}
                  tickEnd={treePad(depth, z) - z(2)}
                  last={last}
                />
              ) : null}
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
                rails={[...rails, !last]}
                onLongPress={onLongPress}
                rootUri={entry.uri}
                drag={drag}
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
    label: {color: tokens.fgDim, fontSize: z(16), flexShrink: 1},
    pressed: {backgroundColor: tokens.menuTile},
    lifted: {backgroundColor: tokens.menuTile, opacity: 0.5},
    dropTarget: {backgroundColor: tokens.selection, borderWidth: 1, borderColor: tokens.accent},
    actions: {flexDirection: 'row', alignItems: 'center'},
    action: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
  });
