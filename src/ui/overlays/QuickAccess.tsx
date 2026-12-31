/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useMemo, useRef, useState, type ComponentProps, type RefObject} from 'react';
import {Animated, FlatList, Keyboard, StyleSheet, Text, useWindowDimensions, View, type TextInputInstance, type TextStyle} from 'react-native';
import {read} from '../../host/files';
import type {Keybinding} from '../../host/keybindings';
import {workspaceSymbols, type WorkspaceSymbolHit} from '../../host/languageFeatures';
import {addRecentCommand, recentCommands, recentFiles, removeRecentFile, type RecentFile} from '../../host/quickHistory';
import {useExtensionPrompts} from '../../host/quickInput';
import type {FileEntry} from '../../services/vscode-types';
import {paletteCommands} from '../commands';
import {formatFileError} from '../explorer';
import {FileIcon} from '../FileIcon';
import {extractRangeFromFilter, type IMatch} from '../generated/vscodeQuickAccess';
import {Icon} from '../Icon';
import {useKeyboardInset} from '../layout';
import {Pressable} from '../Pressable';
import {
  ALL_HELP,
  BOX_HELP,
  closeQuickAccess,
  commandRows,
  EMPTY_TEXT,
  fileMatcher,
  lineRow,
  NO_FOLDER,
  parseValue,
  prepareQuery,
  recentRows,
  singleRow,
  symbolRows,
  takenBy,
  useQuickAccess,
  type Row,
} from '../quickAccess';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {TextInput} from '../TextInput';
import {useEditorTabs} from '../useEditorTabs';
import {useReducedMotion} from '../useReducedMotion';
import {isMark, markText} from './marks';
import {SafeModal} from './SafeModal';

export type QuickAccessProps = {
  /** The open folder, for its recent files; undefined with none. */
  folderId: string | undefined;
  /** Every file of the folder. */
  walk: () => Promise<FileEntry[]>;
  /** The lines of the editor's file, or null with no text editor. */
  editorLines: () => Promise<string[] | null>;
  keys: Keybinding[];
  onOpenFile: (file: RecentFile, line?: number, column?: number) => void;
  onFileGone: (file: RecentFile) => void;
  onRun: (id: string) => void;
  onSearchText: (text: string) => void;
  onOpenSymbol: (hit: WorkspaceSymbolHit) => void;
  onGotoLine: (line: number, column: number) => void;
};

/** VS Code waits this long after a letter before it searches files or symbols. */
const TYPING_DELAY_MS = 200;
/** Files scored between two turns of the JS thread. */
const SLICE = 500;
const KEYBOARD_DELAY_MS = 80;
const KEYBOARD_RETRY_MS = 500;
/** The keyboard comes back once the dialog is gone. */
const RESTORE_DELAY_MS = 100;
const PLACEHOLDER = 'Search files by name (append : to go to line or @ to go to symbol)';

/** The list of the title bar's search box: files, commands and what a first character asks for. */
export function QuickAccess(props: QuickAccessProps) {
  const open = useQuickAccess(state => state.open);
  const opening = useQuickAccess(state => state.opening);
  const still = useReducedMotion();
  const field = useRef<TextInputInstance>(null);
  // Android ignores a request for the keyboard until the dialog's window takes input, a little after it is shown.
  const openKeyboard = () => {
    setTimeout(() => field.current?.focus(), KEYBOARD_DELAY_MS);
    setTimeout(() => {
      if (!Keyboard.isVisible()) {
        field.current?.blur();
        field.current?.focus();
      }
    }, KEYBOARD_RETRY_MS);
  };
  // An extension's question takes the list's place, as in VS Code.
  const asked = useExtensionPrompts(state => !!state.prompt);
  useEffect(() => {
    if (asked) {
      closeQuickAccess();
    }
  }, [asked]);
  const dismiss = (giveKeyboardBack: boolean) => {
    const {restore} = useQuickAccess.getState();
    closeQuickAccess();
    if (giveKeyboardBack && restore) {
      setTimeout(restore, RESTORE_DELAY_MS);
    }
  };
  return (
    <SafeModal visible={open} fade={!still.current} onRequestClose={() => dismiss(false)} onShow={openKeyboard}>
      {open ? <List key={opening} {...props} field={field} still={still.current} onDismiss={() => dismiss(true)} /> : null}
    </SafeModal>
  );
}

function List(props: QuickAccessProps & {still: boolean; field: RefObject<TextInputInstance | null>; onDismiss: () => void}) {
  const {folderId, walk, editorLines, keys, field, onDismiss} = props;
  const {value, help, anchor} = useQuickAccess.getState();
  const [text, setText] = useState(value);
  const [noHelp, setNoHelp] = useState(false);
  const [recents, setRecents] = useState<RecentFile[]>([]);
  const [used, setUsed] = useState<string[]>([]);
  const [files, setFiles] = useState<RecentFile[]>();
  const [fileError, setFileError] = useState('');
  const [matched, setMatched] = useState<{key: string; rows: Row[]}>();
  const [lines, setLines] = useState<string[] | null>();
  const [symbols, setSymbols] = useState<{filter: string; rows: Row[]}>();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<Row>>(null);
  const walked = useRef(false);
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const {width, height} = useWindowDimensions();
  const keyboard = useKeyboardInset();

  const {mode, filter} = parseValue(text);
  const ranged = mode === 'files' ? extractRangeFromFilter(filter, ['@']) : undefined;
  const fileText = mode === 'files' ? (ranged?.filter ?? filter) : '';
  const query = useMemo(() => prepareQuery(fileText), [fileText]);
  const helpShown = mode === 'files' && !filter && help && !noHelp;
  const recentShown = useMemo(() => (mode === 'files' ? recentRows(query, recents) : []), [mode, query, recents]);

  useEffect(() => {
    void recentCommands().then(setUsed);
    if (folderId) {
      void recentFiles(folderId).then(setRecents);
    }
  }, [folderId]);

  useEffect(() => {
    if (mode !== 'files' || !folderId || walked.current) {
      return;
    }
    walked.current = true;
    walk().then(
      entries => setFiles(entries.map(({uri, name, path}) => ({uri, name, path: path ?? name}))),
      err => {
        setFiles([]);
        setFileError(formatFileError(err));
      },
    );
  }, [mode, folderId, walk]);

  const taken = useMemo(() => takenBy(recentShown), [recentShown]);
  const matchKey = `${query.original}\n${files?.length}\n${taken.size}`;
  useEffect(() => {
    if (!files || mode !== 'files') {
      return;
    }
    const matcher = fileMatcher(query, files, taken);
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      if (matcher.step(query.normalized ? SLICE : files.length)) {
        setMatched({key: matchKey, rows: matcher.rows()});
      } else {
        timer = setTimeout(step, 0);
      }
    };
    if (query.normalized) {
      timer = setTimeout(step, TYPING_DELAY_MS);
    } else {
      step();
    }
    return () => clearTimeout(timer);
  }, [mode, query, files, taken, matchKey]);

  useEffect(() => {
    if (mode === 'line' && lines === undefined) {
      void editorLines().then(setLines, () => setLines(null));
    }
  }, [mode, lines, editorLines]);

  useEffect(() => {
    if (mode !== 'symbols') {
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void workspaceSymbols(filter).then(hits => live && setSymbols({filter, rows: symbolRows(hits)}));
    }, TYPING_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [mode, filter]);

  const mark = mode === 'commands' && isMark(filter);
  const commandList = useMemo(
    () => (mode === 'commands' ? commandRows(filter, paletteCommands(), used, keys) : []),
    [mode, filter, used, keys],
  );
  const matching = mode === 'files' && !helpShown && !!folderId && matched?.key !== matchKey;
  const fileRows = !helpShown && matched?.key === matchKey ? matched.rows : [];
  const rows: Row[] =
    mode === 'commands'
      ? commandList
      : mode === 'symbols'
        ? symbols?.filter === filter
          ? symbols.rows
          : []
        : mode === 'line'
          ? lines === undefined
            ? []
            : [lineRow(filter, lines)]
          : mode === 'help'
            ? ALL_HELP
            : mode === 'files'
              ? [...(helpShown ? BOX_HELP : []), ...recentShown, ...fileRows]
              : [singleRow(mode, filter)];

  let note = '';
  if (mode === 'files' && !folderId) {
    note = NO_FOLDER;
  } else if (mode === 'files' && fileError && !helpShown) {
    note = fileError;
  } else if (mode === 'files' && !helpShown && !files) {
    note = 'Reading files...';
  } else if (!rows.length && !matching && (mode !== 'symbols' || symbols?.filter === filter)) {
    note = EMPTY_TEXT[mode] ?? '';
  }

  const selected = Math.min(index, Math.max(0, rows.length - 1));
  const rowHeight = Math.max(ROW_HEIGHT, z(ROW_HEIGHT));

  const retype = (next: string) => {
    setText(next);
    setIndex(0);
    if (mode === 'line' && parseValue(next).mode !== 'line') {
      setLines(undefined);
    }
  };

  const openFile = async (file: RecentFile, recent: boolean, line?: number, column?: number) => {
    if (recent && folderId && !useEditorTabs.getState().dirty[file.uri]) {
      try {
        await read(file.uri);
      } catch (err) {
        // Any other failure (too large, not text) is for the editor to report.
        if ((err as {code?: string}).code === 'NOT_FOUND') {
          void removeRecentFile(folderId, file.uri);
          props.onFileGone(file);
          return;
        }
      }
    }
    props.onOpenFile(file, line, column);
  };

  const choose = (row: Row | undefined) => {
    const action = row?.action;
    if (!action) {
      return;
    }
    if (action.type === 'type') {
      setNoHelp(action.help === false);
      retype(action.value);
      return;
    }
    closeQuickAccess();
    if (action.type === 'command') {
      if (mode === 'commands') {
        void addRecentCommand(action.id);
      }
      props.onRun(action.id);
    } else if (action.type === 'file') {
      void openFile(action.file, action.recent, ranged?.range.startLineNumber, ranged?.range.startColumn);
    } else if (action.type === 'text') {
      props.onSearchText(action.text);
    } else if (action.type === 'symbol') {
      props.onOpenSymbol(action.hit);
    } else {
      props.onGotoLine(action.line, action.column);
    }
  };

  // Enter before the typing delay is over: match now, so that it opens what was typed.
  const submit = () => {
    if (matching && files && !recentShown.length) {
      const matcher = fileMatcher(query, files, taken);
      matcher.step(files.length);
      choose(matcher.rows()[0]);
    } else {
      choose(rows[selected]);
    }
  };

  const move = (by: number) => {
    if (rows.length) {
      const next = (selected + by + rows.length) % rows.length;
      setIndex(next);
      list.current?.scrollToIndex({index: next, viewPosition: 0.5});
    }
  };

  const onKeyDown = (event: {nativeEvent: {key?: string; ctrlKey?: boolean}}) => {
    const {key, ctrlKey} = event.nativeEvent;
    if (key === 'ArrowDown' || (ctrlKey && key?.toLowerCase() === 'p')) {
      move(1);
    } else if (key === 'ArrowUp') {
      move(-1);
    } else if (key === 'Escape') {
      onDismiss();
    }
  };

  // The field grows from the box to the card, then the rows fade in.
  const [grow] = useState(() => new Animated.Value(props.still ? 1 : 0));
  const [fade] = useState(() => new Animated.Value(props.still ? 1 : 0));
  useEffect(() => {
    if (!props.still) {
      Animated.timing(grow, {toValue: 1, duration: 150, useNativeDriver: false}).start();
      Animated.timing(fade, {toValue: 1, delay: 50, duration: 100, useNativeDriver: false}).start();
    }
  }, [grow, fade, props.still]);

  const cardWidth = width >= WIDE_DP ? Math.min(CARD_MAX, width - 2 * EDGE) : width - 2 * EDGE;
  const cardLeft = (width - cardWidth) / 2;
  const from = anchor ?? {x: cardLeft, width: cardWidth - CLOSE_DP};
  const inset = (start: number) => grow.interpolate({inputRange: [0, 1], outputRange: [Math.max(0, start), 0]});

  return (
    <Pressable feedback={false} style={styles.scrim} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Dismiss search">
      <Pressable
        feedback={false}
        style={[styles.card, {width: cardWidth}, keyboard ? null : {maxHeight: height * UNTYPED_MAX}]}
        onPress={() => undefined}
        accessible={false}>
        <View style={styles.cardBody} {...({onKeyDown} as ComponentProps<typeof View>)}>
          <View style={styles.fieldRow}>
            <Animated.View
              style={[
                styles.fieldBox,
                {
                  marginLeft: inset(from.x - cardLeft),
                  marginRight: inset(cardLeft + cardWidth - CLOSE_DP - from.x - from.width),
                  height: grow.interpolate({inputRange: [0, 1], outputRange: [32, 40]}),
                },
              ]}>
              <TextInput
                ref={field}
                value={text}
                onChangeText={next => {
                  setNoHelp(false);
                  retype(next);
                }}
                onFocus={() => field.current?.setSelection(text.length, text.length)}
                onSubmitEditing={submit}
                submitBehavior="submit"
                returnKeyType="go"
                placeholder={PLACEHOLDER}
                accessibilityLabel="Search files by name"
                placeholderTextColor={tokens.placeholder}
                style={styles.input}
              />
            </Animated.View>
            <Pressable style={styles.close} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size={z(18)} color={tokens.quickFg} />
            </Pressable>
          </View>
          <Animated.View style={[styles.cardBody, {opacity: fade}]}>
            {mark ? (
              <>
                <Text style={styles.markTitle}>Origin</Text>
                <Text style={styles.mark}>{markText()}</Text>
                <Pressable style={[styles.row, {height: rowHeight}]} onPress={onDismiss} accessibilityRole="button" accessibilityLabel="Close">
                  <Text style={styles.label}>Close</Text>
                </Pressable>
              </>
            ) : (
              <FlatList
                ref={list}
                style={styles.list}
                data={rows}
                extraData={selected}
                keyExtractor={row => row.key}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={12}
                windowSize={5}
                getItemLayout={(_, at) => ({length: rowHeight, offset: rowHeight * at, index: at})}
                renderItem={({item, index: at}) => (
                  <ListRow
                    row={item}
                    height={rowHeight}
                    selected={at === selected}
                    heading={item.group !== rows[at - 1]?.group ? item.group : undefined}
                    divided={at > 0 && item.group !== rows[at - 1]?.group}
                    wide={cardWidth >= SHORTCUT_DP}
                    onPress={() => choose(item)}
                  />
                )}
                ListFooterComponent={note ? <Text style={styles.note}>{note}</Text> : undefined}
              />
            )}
          </Animated.View>
        </View>
      </Pressable>
    </Pressable>
  );
}

function Matched({text, matches, style, match}: {text: string; matches?: IMatch[]; style: TextStyle; match: TextStyle}) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const {start, end} of matches ?? []) {
    parts.push(text.slice(at, start), <Text key={start} style={match}>{text.slice(start, end)}</Text>);
    at = end;
  }
  parts.push(text.slice(at));
  return (
    <Text style={style} numberOfLines={1}>
      {parts}
    </Text>
  );
}

function ListRow({row, height, selected, heading, divided, wide, onPress}: {
  row: Row;
  height: number;
  selected: boolean;
  heading: string | undefined;
  divided: boolean;
  wide: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(makeStyles);
  const on = selected ? styles.onSelected : null;
  const match = selected ? styles.matchSelected : styles.match;
  return (
    <Pressable
      style={[styles.row, {height}, divided && styles.divided, selected && styles.selected]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{selected}}
      accessibilityLabel={[row.label, row.description, row.group].filter(Boolean).join(', ')}>
      {row.icon ? <FileIcon name={row.icon} /> : null}
      <View style={styles.texts}>
        <Matched text={row.label} matches={row.highlights} style={{...styles.label, ...on}} match={match} />
        {row.description ? (
          <View style={styles.descriptionBox}>
            <Matched text={row.description} matches={row.descriptionHighlights} style={{...styles.description, ...on}} match={match} />
          </View>
        ) : null}
      </View>
      {wide && row.shortcut ? <Text style={[styles.description, on]}>{row.shortcut}</Text> : null}
      {heading ? <Text style={[styles.group, on]}>{heading}</Text> : null}
    </Pressable>
  );
}

const ROW_HEIGHT = 48;
const EDGE = 8;
const WIDE_DP = 600;
const CARD_MAX = 600;
const SHORTCUT_DP = 480;
const CLOSE_DP = 48;
/** With the keyboard down the card leaves this much of the window. */
const UNTYPED_MAX = 0.7;

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    scrim: {flex: 1, alignItems: 'center', paddingBottom: EDGE},
    card: {
      flexShrink: 1,
      backgroundColor: tokens.quickBg,
      borderWidth: 1,
      borderColor: tokens.widgetBorder,
      borderRadius: 8,
      elevation: 8,
      shadowColor: tokens.widgetShadow,
      overflow: 'hidden',
    },
    cardBody: {flexShrink: 1},
    fieldRow: {flexDirection: 'row', alignItems: 'center', height: 48},
    fieldBox: {flex: 1},
    input: {
      flex: 1,
      marginHorizontal: 4,
      paddingVertical: 0,
      paddingHorizontal: 8,
      backgroundColor: tokens.inputBg,
      color: tokens.fg,
      borderWidth: 1,
      borderColor: tokens.focusBorder,
      borderRadius: 4,
      fontSize: z(14),
    },
    close: {width: CLOSE_DP, height: 48, alignItems: 'center', justifyContent: 'center'},
    list: {flexGrow: 0, flexShrink: 1},
    row: {flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12},
    divided: {borderTopWidth: 1, borderTopColor: tokens.groupBorder},
    selected: {backgroundColor: tokens.optionSelected},
    onSelected: {color: tokens.optionSelectedFg},
    texts: {flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8},
    label: {flexShrink: 1, color: tokens.quickFg, fontSize: z(16)},
    descriptionBox: {flex: 1, minWidth: 0},
    description: {color: tokens.fgMuted, fontSize: z(13)},
    match: {color: tokens.matchFg, fontWeight: '700'},
    matchSelected: {color: tokens.matchFocusFg, fontWeight: '700'},
    group: {color: tokens.groupFg, fontSize: z(12)},
    note: {color: tokens.fgMuted, fontSize: z(14), paddingHorizontal: 12, paddingVertical: 14},
    markTitle: {color: tokens.quickFg, fontWeight: '600', fontSize: z(14), paddingHorizontal: 16, paddingTop: 8},
    mark: {color: tokens.fgDim, fontSize: z(15), lineHeight: z(22), paddingHorizontal: z(16), paddingVertical: z(8)},
  });
