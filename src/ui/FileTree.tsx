/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View, type GestureResponderEvent, type HostInstance} from 'react-native';
import {Pressable} from './Pressable';
import type {FileEntryDTO} from '../host/files';
import {EXPLORER_HEADER} from './explorer';
import {Icon} from './Icon';
import type {IconName} from './icons';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {CHEVRON_SIZE, IndentGuides, treePad, useGuidesVisible} from './TreeGuides';

type Props = {
  entries: Array<FileEntryDTO>;
  expanded: Record<string, boolean>;
  childrenByUri: Record<string, Array<FileEntryDTO>>;
  onOpenFile: (entry: FileEntryDTO) => void;
  onOpenDir: (entry: FileEntryDTO) => void;
  /** Row to bring into view: its node goes to `onReveal` once the row is mounted. */
  revealUri?: string | null;
  onReveal?: (row: HostInstance) => void;
  /** The file on screen or the row tapped last; its folder's line is bright. */
  currentUri?: string | null;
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

type Rows = Pick<Props, 'entries' | 'expanded' | 'childrenByUri'>;

/** The folder whose line is bright: the current row when it is open and has items, else the folder that holds it. Undefined when the row is not visible. */
function activeFolder(current: string, {entries, expanded, childrenByUri}: Rows, parent: string | null = null): string | null | undefined {
  for (const {uri} of entries) {
    const kids = expanded[uri] ? childrenByUri[uri] ?? [] : [];
    if (uri === current) {
      return kids.length ? uri : parent;
    }
    const found = activeFolder(current, {entries: kids, expanded, childrenByUri}, uri);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

export function FileTree(props: Props) {
  const active = props.currentUri ? activeFolder(props.currentUri, props) ?? null : null;
  return <TreeLevel {...props} guides={useGuidesVisible()} active={active} path={[]} />;
}

function TreeLevel({
  entries,
  expanded,
  childrenByUri,
  onOpenFile,
  onOpenDir,
  revealUri,
  onReveal,
  currentUri,
  guides,
  active,
  path,
  onLongPress,
  rootUri = '',
  drag,
}: Props & {guides: boolean; active: string | null; path: string[]}) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <View>
      {entries.map(entry => {
        const open = Boolean(expanded[entry.uri]);
        const current = entry.uri === currentUri;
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
              accessibilityState={{selected: current, ...(entry.type === 'directory' ? {expanded: open} : {})}}
              style={({pressed}) => [
                styles.row,
                {paddingLeft: treePad(path.length, z)},
                current && styles.current,
                pressed && styles.pressed,
                drag?.lifted === entry.uri && styles.lifted,
                drag?.target === entry.uri && styles.dropTarget,
              ]}>
              {guides ? <IndentGuides path={path} active={active} /> : null}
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
                currentUri={currentUri}
                guides={guides}
                active={active}
                path={[...path, entry.uri]}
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
    current: {backgroundColor: tokens.currentRow},
    pressed: {backgroundColor: tokens.menuTile},
    lifted: {backgroundColor: tokens.menuTile, opacity: 0.5},
    dropTarget: {backgroundColor: tokens.selection, borderWidth: 1, borderColor: tokens.accent},
    actions: {flexDirection: 'row', alignItems: 'center'},
    action: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
  });
