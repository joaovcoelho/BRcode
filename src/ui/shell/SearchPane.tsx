/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, View, type HostInstance, type TextInputInstance, type TextInputProps } from 'react-native';
import type { TextMatch } from '../../core/searchTypes';
import { FileIcon } from '../FileIcon';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { Button } from '../Button';
import { Pressable } from '../Pressable';
import { searchRows, type SearchRow } from '../searchModel';
import { TextInput } from '../TextInput';
import { GUIDE_WIDTH, LevelGuide, guideX, treePad } from '../TreeGuides';
import { TreeRow, Twistie, rowColor } from '../TreeRow';
import { useTreeLines, type TreeLines } from '../useTreeLines';
import { ActionTray, useActionTray, type MenuItem } from './DropTray';
import { usePreviewed } from './PageLayers';
import { useChrome, useStyles, type Chrome } from './useChrome';
import type { SearchState, SearchTarget } from './useWorkspaceSearch';

const TOUCH = 48;
const useRowHeight = () => Math.max(TOUCH, useChrome().z(TOUCH));

type ButtonProps = { label: string; icon: IconName; on?: boolean; disabled?: boolean; onPress: () => void };

function IconButton({ label, icon, on, disabled, onPress }: ButtonProps) {
  const { z, tokens } = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, on && styles.buttonOn]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ ...(on !== undefined && { selected: on }), ...(disabled && { disabled }) }}
    >
      <Icon name={icon} size={z(20)} color={disabled ? tokens.fgDim : undefined} />
    </Pressable>
  );
}

/** A word to tap in a line of text. */
function Link({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} style={styles.link} onPress={onPress}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/** VS Code's title buttons of the Search view. */
export function SearchActions({ search }: { search: SearchState }) {
  const unfolded = search.anyOpen || !search.files.length;
  return (
    <>
      {search.status === 'searching' && search.slow ? (
        <IconButton label="Cancel Search" icon="search-stop" onPress={search.onCancel} />
      ) : (
        <IconButton label="Refresh" icon="refresh" onPress={search.onRun} />
      )}
      <IconButton label="Clear Search Results" icon="clear-all" onPress={search.onClear} />
      <IconButton label={unfolded ? 'Collapse All' : 'Expand All'} icon={unfolded ? 'collapse-all' : 'expand-all'} onPress={search.onFoldAll} />
    </>
  );
}

/** VS Code's text for a search that found nothing, naming the filters that may hide the word. */
function noResults({ include, exclude, onlyOpenEditors }: SearchState): string {
  const found = `No results found${onlyOpenEditors ? ' in open editors' : ''}`;
  const within = onlyOpenEditors ? 'matching' : 'in';
  if (include && exclude) {
    return `${found} ${within} '${include}' excluding '${exclude}'.`;
  }
  if (include) {
    return `${found} ${within} '${include}'.`;
  }
  if (exclude) {
    return `${found} excluding '${exclude}'.`;
  }
  return `${found}. Review your configured exclusions and check your gitignore files.`;
}

function messages(search: SearchState): string[] {
  const { status, count } = search;
  const out: string[] = [];
  if (search.copying) {
    out.push('The folder is still being copied. Results may be incomplete.');
  }
  if (count) {
    out.push(search.countLine);
  }
  if (search.limitHit) {
    out.push('The result set only contains a subset of all matches. Be more specific in your search to narrow down the results.');
  }
  if (status === 'cancelled') {
    out.push(count ? 'The search was stopped. Showing partial results.' : 'Search was canceled before any results could be found.');
  }
  if (status === 'done' && !count && !search.error) {
    out.push(noResults(search));
  }
  if (search.scanned && status !== 'idle') {
    out.push('The extension host is not running: ignore files are not applied.');
  }
  return out;
}

/** VS Code's question before Replace All. */
export function replaceQuestion({ count, files, replace }: SearchState): string {
  const what = `Replace ${count} ${count === 1 ? 'occurrence' : 'occurrences'} across ${files.length} ${files.length === 1 ? 'file' : 'files'}`;
  if (!replace) {
    return `${what}?`;
  }
  const lines = replace.split('\n');
  return `${what} with '${lines.length > 10 ? `${lines.slice(0, 10).join('\n')}…` : replace}'?`;
}

const askReplaceAll = (search: SearchState) =>
  Alert.alert(
    'Replace All',
    replaceQuestion(search),
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace', onPress: () => void search.onReplaceAll() },
    ],
    { cancelable: true },
  );

type FieldProps = TextInputProps & { history?: string[]; onRecall?: (text: string) => void };

/** A field of the page; the arrow keys of a hardware keyboard step through what was used before. */
function Field({ history = [], onRecall, inputRef, ...props }: FieldProps & { inputRef?: React.Ref<TextInputInstance> }) {
  const styles = useStyles(makeStyles);
  const { tokens } = useChrome();
  const at = useRef(-1);
  return (
    <View
      style={styles.fieldBox}
      onKeyDown={(event) => {
        const { key } = event.nativeEvent;
        if (!onRecall || (key !== 'ArrowUp' && key !== 'ArrowDown')) {
          return;
        }
        const from = history[at.current] === props.value ? at.current : -1;
        const to = Math.max(-1, Math.min(history.length - 1, from + (key === 'ArrowUp' ? 1 : -1)));
        at.current = to;
        onRecall(history[to] ?? '');
      }}
    >
      <TextInput ref={inputRef} placeholderTextColor={tokens.placeholder} style={styles.field} {...props} />
    </View>
  );
}

type Props = {
  search: SearchState;
  /** False while the sidebar is shut: the field must not take the keyboard. */
  visible: boolean;
  onOpen: (target: SearchTarget) => void;
  onOpenFolder: () => void;
  onPreview: (name: string, original: string, modified: string) => void;
  onShowText: (name: string, text: string) => void;
};

export function SearchPane({ search, visible, onOpen, onOpenFolder, onPreview, onShowText }: Props) {
  const styles = useStyles(makeStyles);
  const height = useRowHeight();
  const { lines, touch } = useTreeLines();
  const previewed = usePreviewed();
  const tray = useActionTray();
  const [recent, setRecent] = useState(false);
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
  const latest = useRef({ search, onOpen, onPreview });
  latest.current = { search, onOpen, onPreview };
  const press = useRef((row: SearchRow) => {
    const { search: now, onOpen: open, onPreview: compare } = latest.current;
    if (row.kind === 'file') {
      now.onFold(row.file.path, row.open);
      return;
    }
    const target = now.pick(row.file.path, row.match, row.key);
    if (!target) {
      return;
    }
    if (!now.replacement) {
      open(target);
      return;
    }
    void now.preview(row.file.path).then((diff) => (diff ? compare(diff.name, diff.original, diff.modified) : open(target)));
  }).current;
  const hold = (row: SearchRow, element: HostInstance) => {
    const match = row.kind === 'match' ? row.match : undefined;
    const items: MenuItem[] = [{ label: 'Dismiss', onPress: () => latest.current.search.onDismiss(row.file.path, match) }];
    if (latest.current.search.showReplace && latest.current.search.canReplace) {
      items.unshift({ label: match ? 'Replace' : 'Replace All', onPress: () => void latest.current.search.onReplace(row.file.path, match) });
    }
    tray.open(element as Parameters<typeof tray.open>[0], items);
  };
  const holdRef = useRef(hold);
  holdRef.current = hold;
  const longPress = useRef((row: SearchRow, element: HostInstance) => holdRef.current(row, element)).current;

  if (!search.hasFolder) {
    return (
      <View testID="activity-search" style={styles.header}>
        <Text style={styles.note}>Open a folder to search.</Text>
        <Button label="Open Folder" onPress={onOpenFolder} />
      </View>
    );
  }

  const choose = (text: string) => {
    setRecent(false);
    search.onQuery(text);
  };
  const selectedPath = rows.find((row) => row.key === search.selected)?.file.path;
  const stopped = search.last?.stoppedAfter !== undefined;
  // Right after an Undo its own lines show these; later, after a folder switch or a restart, these do.
  const old = search.outcome?.old.length ? search.outcome.old : search.left;
  const oldLinks = old.map(({ path, text }) => (
    <Link key={path} label={old.length > 1 ? `Show old text of ${path}` : 'Show old text'} onPress={() => onShowText(path.slice(path.lastIndexOf('/') + 1), text)} />
  ));
  const header = (
    <View style={styles.header} onLayout={(event) => (headerHeight.current = event.nativeEvent.layout.height)}>
      <View style={styles.line}>
        <IconButton label="Toggle Replace" icon={search.showReplace ? 'chevron-down' : 'chevron-right'} on={search.showReplace} onPress={search.onToggleReplace} />
        <Field
          inputRef={field}
          testID="search-query"
          value={search.query}
          onChangeText={search.onQuery}
          onSubmitEditing={search.onSubmit}
          returnKeyType="search"
          placeholder="Search"
          accessibilityLabel="Search in files"
          history={search.history.searches}
          onRecall={choose}
        />
      </View>
      <View style={styles.line}>
        <IconButton label="Match Case" icon="case-sensitive" on={search.matchCase} onPress={search.onToggleCase} />
        <IconButton label="Match Whole Word" icon="whole-word" on={search.wholeWord} onPress={search.onToggleWord} />
        <IconButton label="Use Regular Expression" icon="regex" on={search.regex} onPress={search.onToggleRegex} />
        {empty && search.history.searches.length ? <IconButton label="Recent searches" icon="history" on={recent} onPress={() => setRecent(!recent)} /> : null}
        <View style={styles.space} />
        <IconButton label="Toggle Search Details" icon="ellipsis" on={search.details} onPress={search.onToggleDetails} />
      </View>
      {recent && empty
        ? search.history.searches.slice(0, 10).map((text) => (
            <Pressable key={text} style={styles.recent} accessibilityRole="button" accessibilityLabel={`Search for ${text}`} onPress={() => choose(text)}>
              <Text style={styles.recentText} numberOfLines={1}>
                {text}
              </Text>
            </Pressable>
          ))
        : null}
      {search.showReplace ? (
        <>
          <View style={styles.line}>
            <Field
              testID="search-replace"
              value={search.replace}
              onChangeText={search.onReplaceText}
              placeholder="Replace"
              accessibilityLabel="Replace"
              history={search.history.replaces}
              onRecall={search.onReplaceText}
            />
          </View>
          <View style={styles.line}>
            <IconButton label="Preserve Case" icon="preserve-case" on={search.preserveCase} onPress={search.onTogglePreserveCase} />
            <View style={styles.space} />
            <IconButton label="Replace All" icon="replace-all" disabled={!search.canReplace} onPress={() => askReplaceAll(search)} />
          </View>
        </>
      ) : null}
      {search.details ? (
        <>
          <Text style={styles.note}>files to include</Text>
          <View style={styles.line}>
            <Field testID="search-include" value={search.include} onChangeText={search.onInclude} onSubmitEditing={search.onSubmit} placeholder="e.g. *.ts, src/**/include" accessibilityLabel="files to include" />
            <IconButton label="Search only in Changed Files (Source Control)" icon="edit-code" on={search.onlyChanged} onPress={search.onToggleChanged} />
            <IconButton label="Search only in Open Editors" icon="book" on={search.onlyOpenEditors} onPress={search.onToggleOpenEditors} />
          </View>
          <Text style={styles.note}>files to exclude</Text>
          <View style={styles.line}>
            <Field testID="search-exclude" value={search.exclude} onChangeText={search.onExclude} onSubmitEditing={search.onSubmit} placeholder="e.g. *.ts, src/**/exclude" accessibilityLabel="files to exclude" />
            <IconButton label="Use Exclude Settings and Ignore Files" icon="exclude" on={search.useExcludes} onPress={search.onToggleExcludes} />
          </View>
        </>
      ) : null}
      {search.error || search.replaceError ? <Text style={styles.error}>{search.error || search.replaceError}</Text> : null}
      {search.progress ? (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          {search.progress.total ? `Replacing ${search.progress.done} of ${search.progress.total} files` : 'Replacing…'}
        </Text>
      ) : search.outcome ? (
        <View>
          {search.outcome.messages.map((text) => (
            <Text key={text} style={styles.note} accessibilityLiveRegion="polite">
              {text}
            </Text>
          ))}
          {search.outcome.undo && search.last ? <Link label="Undo" onPress={() => void search.onUndo()} /> : null}
        </View>
      ) : search.last ? (
        <View style={styles.line}>
          <Text style={[styles.note, styles.space]}>
            {stopped
              ? `Replace stopped after ${search.last.stoppedAfter} of ${search.last.files} files.`
              : `Last replace: ${search.last.occurrences} in ${search.last.files} ${search.last.files === 1 ? 'file' : 'files'}`}
          </Text>
          <Link label="Undo" onPress={() => void search.onUndo()} />
        </View>
      ) : null}
      {!search.outcome?.old.length && search.left.length ? (
        <Text style={styles.note}>{`Not restored by Undo: ${search.left.map(({ path }) => path.slice(path.lastIndexOf('/') + 1)).join(', ')}`}</Text>
      ) : null}
      {search.progress ? null : oldLinks}
      {messages(search).map((text) => (
        <Text key={text} style={styles.note} accessibilityLiveRegion="polite">
          {text}
        </Text>
      ))}
      {!search.useExcludes && search.status !== 'idle' ? (
        <View style={styles.line}>
          <Text style={[styles.note, styles.space]}>Exclude settings and ignore files are disabled</Text>
          <Link label="enable" onPress={search.onToggleExcludes} />
        </View>
      ) : null}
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
            digits={String(item.file.matches.reduce((max, m) => Math.max(max, m.line), 0)).length}
            replacement={item.kind === 'match' ? search.replacement?.(item.match) : undefined}
            lines={lines}
            press={press}
            hold={longPress}
          />
        )}
      />
      <ActionTray tray={tray} label="Search result actions" />
    </View>
  );
}

type RowProps = {
  row: SearchRow;
  height: number;
  selected: boolean;
  activeFolder: boolean;
  lineNumber: boolean;
  /** Digits of the file's largest line number: its numbers share one width. */
  digits: number;
  /** With a replace text: what takes the place of the match. */
  replacement?: string;
  lines: TreeLines;
  press: (row: SearchRow) => void;
  hold: (row: SearchRow, element: HostInstance) => void;
};

/** The space that takes a match row's text clear of the file's indent guide. */
export const afterGuide = (z: (px: number) => number) => Math.max(0, guideX(1, z) + GUIDE_WIDTH + z(2) - treePad(1, z));

const spoken = (match: TextMatch, replacement?: string) =>
  `line ${match.line}, ${match.before}${match.inside}${match.after}${replacement === undefined ? '' : `, replace with ${replacement}`}`;

/** The same row for the same result: a new batch redraws only what changed. */
export const ResultRow = memo(
  function SearchResultRow({ row, height, selected, activeFolder, lineNumber, digits, replacement, lines, press, hold }: RowProps) {
    const { tokens, z } = useChrome();
    const styles = useStyles(makeStyles);
    const element = useRef<HostInstance>(null);
    const current = selected ? 'focused' : null;
    const color = rowColor(tokens, current);
    const shared = {
      ref: element,
      current,
      style: { height, minHeight: height },
      onPress: () => press(row),
      onLongPress: () => hold(row, element.current!),
      accessibilityActions: [{ name: 'longpress', label: 'Result actions' }],
      onAccessibilityAction: () => hold(row, element.current!),
    } as const;
    if (row.kind === 'file') {
      const slash = row.file.path.lastIndexOf('/');
      const name = row.file.path.slice(slash + 1);
      const folder = row.file.path.slice(0, Math.max(0, slash));
      const count = row.file.matches.length;
      return (
        <TreeRow
          {...shared}
          depth={0}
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
      <TreeRow {...shared} depth={1} accessibilityLabel={spoken(match, replacement)} accessibilityState={{ selected }}>
        <LevelGuide depth={1} active={activeFolder} lines={lines} />
        {lineNumber ? <Text style={[styles.lineNumber, { width: z(8 * digits), marginLeft: afterGuide(z) }]}>{match.line}</Text> : null}
        <Text style={[styles.preview, { color }]} numberOfLines={1}>
          {match.before}
          <Text testID="search-match" style={replacement === undefined ? styles.match : styles.removed}>
            {match.inside}
          </Text>
          {replacement === undefined ? null : (
            <Text testID="search-replacement" style={styles.inserted}>
              {replacement}
            </Text>
          )}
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
    a.digits === b.digits &&
    a.replacement === b.replacement &&
    a.lines.mode === b.lines.mode,
);

const makeStyles = ({ tokens, z }: Chrome) => {
  const touch = Math.max(TOUCH, z(TOUCH));
  return StyleSheet.create({
    page: { flex: 1 },
    header: { paddingHorizontal: z(8), paddingTop: z(8), paddingBottom: z(4) },
    line: { flexDirection: 'row', alignItems: 'center', gap: z(2), marginBottom: z(4) },
    space: { flex: 1 },
    button: { minWidth: touch, minHeight: touch, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent', borderRadius: 4 },
    buttonOn: { backgroundColor: tokens.optionOn, borderColor: tokens.accent },
    fieldBox: { flex: 1 },
    field: { backgroundColor: tokens.inputBg, borderWidth: 1, borderColor: tokens.fieldBorder, borderRadius: 4, color: tokens.fg, minHeight: touch, paddingHorizontal: z(10) },
    recent: { minHeight: touch, justifyContent: 'center', paddingHorizontal: z(10) },
    recentText: { color: tokens.fg, fontSize: z(14) },
    link: { minWidth: touch, minHeight: touch, justifyContent: 'center', alignSelf: 'flex-start' },
    linkText: { color: tokens.link, fontSize: z(14) },
    // Over the page: it comes and goes with each search, and nothing may move.
    progress: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1, height: 2, backgroundColor: tokens.accent },
    note: { color: tokens.fgMuted, fontSize: z(13), marginBottom: z(4) },
    error: { color: tokens.error, fontSize: z(13), marginBottom: z(4) },
    name: { fontSize: z(14), flexShrink: 1 },
    folder: { color: tokens.fgMuted, fontSize: z(12), flex: 1 },
    count: { color: tokens.fgMuted, fontSize: z(12) },
    lineNumber: { color: tokens.fgMuted, fontSize: z(12), textAlign: 'right', fontVariant: ['tabular-nums'] },
    preview: { fontSize: z(13), flex: 1 },
    // High contrast themes have no highlight colour: the underline marks the match there.
    match: { backgroundColor: tokens.matchBg, textDecorationLine: tokens.matchBg ? 'none' : 'underline' },
    removed: { backgroundColor: tokens.removedBg, textDecorationLine: 'line-through' },
    inserted: { backgroundColor: tokens.insertedBg },
  });
};
