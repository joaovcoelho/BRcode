/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { memo, useEffect, useMemo, useRef } from 'react';
import { FlatList, StyleSheet, Text, View, type TextInputInstance } from 'react-native';
import type { TextMatch } from '../../core/searchTypes';
import { FileIcon } from '../FileIcon';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { Pressable } from '../Pressable';
import { countLine, searchRows, type SearchRow } from '../searchModel';
import { TextInput } from '../TextInput';
import { LevelGuide } from '../TreeGuides';
import { TreeRow, Twistie, rowColor } from '../TreeRow';
import { useTreeLines, type TreeLines } from '../useTreeLines';
import { usePreviewed } from './PageLayers';
import { useChrome, useStyles, type Chrome } from './useChrome';
import type { SearchState, SearchTarget } from './useWorkspaceSearch';

const TOUCH = 48;
const useRowHeight = () => Math.max(TOUCH, useChrome().z(TOUCH));

function IconButton({ label, icon, on, onPress }: { label: string; icon: IconName; on?: boolean; onPress: () => void }) {
  const { z } = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      style={[styles.button, on && styles.buttonOn]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={on === undefined ? undefined : { selected: on }}
    >
      <Icon name={icon} size={z(20)} />
    </Pressable>
  );
}

/** VS Code's title buttons of the Search view. */
export function SearchActions({ search }: { search: SearchState }) {
  return (
    <>
      {search.status === 'searching' && search.slow ? (
        <IconButton label="Cancel Search" icon="search-stop" onPress={search.onCancel} />
      ) : (
        <IconButton label="Refresh" icon="refresh" onPress={search.onRun} />
      )}
      <IconButton label="Clear Search Results" icon="clear-all" onPress={search.onClear} />
      <IconButton
        label={search.anyOpen || !search.files.length ? 'Collapse All' : 'Expand All'}
        icon={search.anyOpen || !search.files.length ? 'collapse-all' : 'expand-all'}
        onPress={search.onFoldAll}
      />
    </>
  );
}

function messages(search: SearchState): string[] {
  const { status, count, files } = search;
  const out: string[] = [];
  if (search.copying) {
    out.push('The folder is still being copied. Results may be incomplete.');
  }
  if (count) {
    out.push(countLine(count, files.length));
  }
  if (search.limitHit) {
    out.push('The result set only contains a subset of all matches. Be more specific in your search to narrow down the results.');
  }
  if (status === 'cancelled') {
    out.push(count ? 'The search was stopped. Showing partial results.' : 'Search was canceled before any results could be found.');
  }
  if (status === 'done' && !count && !search.error) {
    out.push('No results found. Review your configured exclusions and check your gitignore files.');
  }
  if (search.scanned && status !== 'idle') {
    out.push('The extension host is not running: ignore files are not applied.');
  }
  return out;
}

type Props = {
  search: SearchState;
  /** False while the sidebar is shut: the field must not take the keyboard. */
  visible: boolean;
  onOpen: (target: SearchTarget) => void;
  onOpenFolder: () => void;
};

export function SearchPane({ search, visible, onOpen, onOpenFolder }: Props) {
  const { tokens } = useChrome();
  const styles = useStyles(makeStyles);
  const height = useRowHeight();
  const { lines, touch } = useTreeLines();
  const previewed = usePreviewed();
  const field = useRef<TextInputInstance>(null);
  const list = useRef<FlatList<SearchRow>>(null);
  const headerHeight = useRef(0);
  const restore = useRef(search.scroll.current);
  const rows = useMemo(() => searchRows(search.files, search.folded, search.collapse), [search.files, search.folded, search.collapse]);
  const empty = !search.query;
  useEffect(() => {
    if (visible && !previewed && empty && search.hasFolder) {
      field.current?.focus();
    }
    // Only when the page comes on screen: clearing the field must not move the focus.
  }, [visible, previewed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rows are memoised; they read the newest handlers from here.
  const latest = useRef({ search, onOpen });
  latest.current = { search, onOpen };
  const press = useRef((row: SearchRow) => {
    const { search: now, onOpen: open } = latest.current;
    if (row.kind === 'file') {
      now.onFold(row.file.path, row.open);
      return;
    }
    const target = now.pick(row.file.path, row.match, row.key);
    if (target) {
      open(target);
    }
  }).current;

  if (!search.hasFolder) {
    return (
      <View testID="activity-search" style={styles.header}>
        <Text style={styles.note}>Open a folder to search.</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Open Folder" style={styles.openFolder} onPress={onOpenFolder}>
          <Text style={styles.openFolderText}>Open Folder</Text>
        </Pressable>
      </View>
    );
  }

  const selectedPath = rows.find((row) => row.key === search.selected)?.file.path;
  const header = (
    <View style={styles.header} onLayout={(event) => (headerHeight.current = event.nativeEvent.layout.height)}>
      <TextInput
        ref={field}
        testID="search-query"
        value={search.query}
        onChangeText={search.onQuery}
        onSubmitEditing={search.onRun}
        returnKeyType="search"
        placeholder="Search"
        accessibilityLabel="Search in files"
        placeholderTextColor={tokens.placeholder}
        style={styles.field}
      />
      <View style={styles.options}>
        <IconButton label="Match Case" icon="case-sensitive" on={search.matchCase} onPress={search.onToggleCase} />
        <IconButton label="Match Whole Word" icon="whole-word" on={search.wholeWord} onPress={search.onToggleWord} />
        <IconButton label="Use Regular Expression" icon="regex" on={search.regex} onPress={search.onToggleRegex} />
      </View>
      {search.error ? <Text style={styles.error}>{search.error}</Text> : null}
      {messages(search).map((text) => (
        <Text key={text} style={styles.note} accessibilityLiveRegion="polite">
          {text}
        </Text>
      ))}
    </View>
  );

  return (
    <View testID="activity-search" style={styles.page}>
      {search.status === 'searching' ? <View testID="search-progress" accessibilityLabel="Searching" style={styles.progress} /> : null}
      <FlatList
        ref={list}
        testID="search-hits"
        {...touch}
        data={rows}
        keyExtractor={(row) => row.key}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        getItemLayout={(_data, index) => ({ length: height, offset: headerHeight.current + height * index, index })}
        initialNumToRender={20}
        windowSize={7}
        scrollEventThrottle={64}
        onScroll={(event) => (search.scroll.current = event.nativeEvent.contentOffset.y)}
        onContentSizeChange={() => {
          if (restore.current > 0) {
            list.current?.scrollToOffset({ offset: restore.current, animated: false });
            restore.current = 0;
          }
        }}
        renderItem={({ item }) => (
          <ResultRow
            row={item}
            height={height}
            selected={item.key === search.selected}
            activeFolder={item.file.path === selectedPath}
            lineNumber={search.showLineNumbers}
            lines={lines}
            press={press}
          />
        )}
      />
    </View>
  );
}

type RowProps = {
  row: SearchRow;
  height: number;
  selected: boolean;
  activeFolder: boolean;
  lineNumber: boolean;
  lines: TreeLines;
  press: (row: SearchRow) => void;
};

const spoken = (match: TextMatch) => `line ${match.line}, ${match.before}${match.inside}${match.after}`;

/** The same row for the same result: a new batch redraws only what changed. */
export const ResultRow = memo(
  function SearchResultRow({ row, height, selected, activeFolder, lineNumber, lines, press }: RowProps) {
    const { tokens } = useChrome();
    const styles = useStyles(makeStyles);
    const current = selected ? 'focused' : null;
    const color = rowColor(tokens, current);
    const rowStyle = { height, minHeight: height };
    if (row.kind === 'file') {
      const slash = row.file.path.lastIndexOf('/');
      const name = row.file.path.slice(slash + 1);
      const folder = row.file.path.slice(0, Math.max(0, slash));
      const count = row.file.matches.length;
      return (
        <TreeRow
          depth={0}
          current={current}
          style={rowStyle}
          onPress={() => press(row)}
          accessibilityLabel={`${name}${folder ? `, ${folder}` : ''}, ${count} ${count === 1 ? 'result' : 'results'}`}
          accessibilityState={{ expanded: row.open }}
        >
          <Twistie open={row.open} />
          <FileIcon name={name} />
          <Text style={[styles.name, { color }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.folder} numberOfLines={1}>
            {folder}
          </Text>
          <Text style={styles.count}>{count}</Text>
        </TreeRow>
      );
    }
    const { match } = row;
    return (
      <TreeRow
        depth={1}
        current={current}
        style={rowStyle}
        onPress={() => press(row)}
        accessibilityLabel={spoken(match)}
        accessibilityState={{ selected }}
      >
        <LevelGuide depth={1} active={activeFolder} lines={lines} />
        {lineNumber ? <Text style={styles.lineNumber}>{match.line}</Text> : null}
        <Text style={[styles.preview, { color }]} numberOfLines={1}>
          {match.before}
          <Text testID="search-match" style={styles.match}>
            {match.inside}
          </Text>
          {match.after}
        </Text>
      </TreeRow>
    );
  },
  (a, b) =>
    a.row.key === b.row.key &&
    (a.row.kind === 'file'
      ? b.row.kind === 'file' && a.row.open === b.row.open && a.row.file.matches.length === b.row.file.matches.length
      : b.row.kind === 'match' && a.row.match === b.row.match) &&
    a.height === b.height &&
    a.selected === b.selected &&
    a.activeFolder === b.activeFolder &&
    a.lineNumber === b.lineNumber &&
    a.lines.mode === b.lines.mode,
);

const makeStyles = ({ tokens, z }: Chrome) =>
  StyleSheet.create({
    page: { flex: 1 },
    header: { paddingHorizontal: z(12), paddingTop: z(8), paddingBottom: z(4) },
    button: { minWidth: Math.max(TOUCH, z(TOUCH)), minHeight: Math.max(TOUCH, z(TOUCH)), alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent', borderRadius: 4 },
    buttonOn: { backgroundColor: tokens.optionOn, borderColor: tokens.accent },
    field: { backgroundColor: tokens.inputBg, borderWidth: 1, borderColor: tokens.fieldBorder, borderRadius: 4, color: tokens.fg, minHeight: Math.max(TOUCH, z(TOUCH)), paddingHorizontal: z(10) },
    options: { flexDirection: 'row', gap: z(4), marginVertical: z(4) },
    progress: { height: 2, backgroundColor: tokens.accent },
    note: { color: tokens.fgMuted, fontSize: z(13), marginBottom: z(4) },
    error: { color: tokens.error, fontSize: z(13), marginBottom: z(4) },
    openFolder: { minHeight: Math.max(TOUCH, z(TOUCH)), alignItems: 'center', justifyContent: 'center', borderRadius: 4, backgroundColor: tokens.buttonBg },
    openFolderText: { color: tokens.buttonFg, fontSize: z(14) },
    name: { fontSize: z(14), flexShrink: 1 },
    folder: { color: tokens.fgMuted, fontSize: z(12), flex: 1 },
    count: { color: tokens.fgMuted, fontSize: z(12) },
    lineNumber: { color: tokens.fgMuted, fontSize: z(12) },
    preview: { fontSize: z(13), flex: 1 },
    // High contrast themes have no highlight colour: the underline marks the match there.
    match: { backgroundColor: tokens.matchBg, textDecorationLine: tokens.matchBg ? 'none' : 'underline' },
  });
