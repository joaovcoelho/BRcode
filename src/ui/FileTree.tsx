/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {memo, useCallback, useDeferredValue, useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View, type GestureResponderEvent, type HostInstance} from 'react-native';
import {Pressable} from './Pressable';
import type {FileEntryDTO} from '../host/files';
import {EXPLORER_HEADER} from './explorer';
import {Icon} from './Icon';
import type {IconName} from './icons';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {FileIcon} from './FileIcon';
import {LevelGuide} from './TreeGuides';
import {TreeRow, rowColor, type Current} from './TreeRow';
import {TREE} from './treeValues';
import type {TreeLines} from './useTreeLines';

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
  lines: TreeLines;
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

type Latest = {current: Props};

export function FileTree(props: Props) {
  // Rows read the handlers from here, so new handlers do not redraw every row.
  const latest = useRef(props);
  latest.current = props;
  // The row the user tapped, until another file comes on screen. It is marked on its own frame; opening a folder
  // updates the whole screen, so that waits for the next one.
  const [tapped, setTapped] = useState<string | null>(null);
  const arrived = useRef(false);
  useEffect(() => {
    if (props.currentUri === tapped) {
      arrived.current = true;
    } else if (arrived.current) {
      arrived.current = false;
      setTapped(null);
    }
  }, [props.currentUri, tapped]);
  const tap = useCallback((entry: FileEntryDTO) => {
    arrived.current = latest.current.currentUri === entry.uri;
    setTapped(entry.uri);
    if (entry.type === 'directory') {
      requestAnimationFrame(() => latest.current.onOpenDir(entry));
    } else {
      latest.current.onOpenFile(entry);
    }
  }, []);
  const currentUri = tapped ?? props.currentUri;
  const active = currentUri ? activeFolder(currentUri, props) ?? null : null;
  return <TreeLevel {...props} currentUri={currentUri} how={tapped ? 'focused' : 'unfocused'} tap={tap} parentUri={props.rootUri ?? ''} depth={0} active={active} latest={latest} />;
}

/** More rows than any screen shows: a long folder opens with these, and the rest follow right after. */
const FIRST_ROWS = 40;

type Shared = {latest: Latest; tap: (entry: FileEntryDTO) => void};
type LevelProps = Rows & Shared & Pick<Props, 'revealUri' | 'currentUri' | 'onLongPress' | 'drag' | 'lines'> & {parentUri: string; depth: number; active: string | null; how: Current};

function TreeLevel({entries, parentUri, depth, ...tree}: LevelProps) {
  const {expanded, childrenByUri, revealUri, currentUri, how, onLongPress, drag, lines, active, latest, tap} = tree;
  const shown = useDeferredValue(entries, entries.length > FIRST_ROWS ? entries.slice(0, FIRST_ROWS) : entries);
  return (
    <View>
      {shown.map(entry => {
        const open = Boolean(expanded[entry.uri]);
        return (
          <View key={entry.uri}>
            <Row
              entry={entry}
              parentUri={parentUri}
              depth={depth}
              open={open}
              current={entry.uri === currentUri ? how : null}
              reveal={entry.uri === revealUri}
              held={!!onLongPress}
              draggable={!!drag}
              lifted={drag?.lifted === entry.uri}
              target={drag?.target === entry.uri}
              latest={latest}
              tap={tap}
            />
            {entry.type === 'directory' && open && childrenByUri[entry.uri] ? (
              <TreeLevel {...tree} entries={childrenByUri[entry.uri]} parentUri={entry.uri} depth={depth + 1} />
            ) : null}
          </View>
        );
      })}
      {depth > 0 && entries.length ? <LevelGuide depth={depth} active={active === parentUri} lines={lines} /> : null}
    </View>
  );
}

type RowProps = Shared & {
  entry: FileEntryDTO;
  parentUri: string;
  depth: number;
  open: boolean;
  current: Current;
  reveal: boolean;
  held: boolean;
  draggable: boolean;
  lifted: boolean;
  target: boolean;
};

/** Memoised: a tap in a folder with hundreds of files redraws only the rows that change. */
const Row = memo(function ExplorerRow({entry, parentUri, depth, open, current, reveal, held, draggable, lifted, target, latest, tap}: RowProps) {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const folder = entry.type === 'directory';
  const color = rowColor(tokens, current);
  const onLongPress = held ? (event: GestureResponderEvent) => latest.current.onLongPress?.(entry, parentUri, event) : undefined;
  return (
    <TreeRow
      ref={
        reveal || draggable
          ? (row: HostInstance | null) => {
              latest.current.drag?.register(entry.uri, row, entry, parentUri);
              if (row && reveal) {
                latest.current.onReveal?.(row);
              }
            }
          : undefined
      }
      depth={depth}
      current={current}
      lifted={lifted}
      target={target}
      onPressOut={draggable ? () => latest.current.drag?.onPressOut() : undefined}
      onPress={() => tap(entry)}
      onLongPress={onLongPress}
      accessibilityActions={held ? [{name: 'longpress', label: 'File actions'}] : undefined}
      onAccessibilityAction={onLongPress ? event => onLongPress(event as unknown as GestureResponderEvent) : undefined}
      accessibilityLabel={entry.name}
      accessibilityState={{selected: !!current, ...(folder ? {expanded: open} : {})}}>
      {/* As VS Code with its default icons: no folder icon, and a file's icon in the column of the arrows. */}
      {folder ? <Icon name={open ? 'chevron-down' : 'chevron-right'} size={z(TREE.twistie)} color={current ? color : undefined} /> : <FileIcon name={entry.name} />}
      <Text style={[styles.label, {color}]} numberOfLines={1}>
        {entry.name}
      </Text>
    </TreeRow>
  );
});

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

const EXPLORER_ACTION_WIDTH = 40;

const makeStyles = ({z, tap}: Chrome) =>
  StyleSheet.create({
    label: {fontSize: z(16), flexShrink: 1},
    actions: {flexDirection: 'row', alignItems: 'center'},
    // Narrower than tall, so that the project name fits beside the four at the usual width.
    action: {width: z(EXPLORER_ACTION_WIDTH), minHeight: Math.max(48, tap), alignItems: 'center', justifyContent: 'center'},
  });
