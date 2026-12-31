/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useMemo, useReducer, useRef, useState} from 'react';
import {FlatList, ScrollView, StyleSheet, Text, useWindowDimensions, View, type FlatListProps} from 'react-native';
import type {Json as CommandArg} from '../core/commands';
import {onConfigurationChange, type Json} from '../host/configuration';
import {cachedSettingsModel, loadSettingsModel, writeSetting, type SettingDef} from '../host/settingsModel';
import {onEscapeKey} from './overlays/CardModal';
import {SafeModal} from './overlays/SafeModal';
import {Icon} from './Icon';
import {Pressable} from './Pressable';
import {buildRows, type SettingsRow} from './settings/filter';
import {Message} from './settings/Message';
import {PageScripts} from './settings/PageScripts';
import {SettingItem} from './settings/SettingItem';
import {box} from './shell/box';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {TextInput} from './TextInput';
import {openExternal} from '../host/app';

const PRIVACY_URL = 'https://joaovcoelho.github.io/BRcode/help/privacy';
const OPEN_SETTINGS = 'workbench.action.openSettings';
const ABOUT = 'about';
const HTML_PREVIEW = 'HTML Preview';
const PAGES = 'Pages that may run scripts';

type ListRow =
  | SettingsRow
  | {kind: 'pages'; section: string; label: string}
  | {kind: 'action'; section: string; label: string; testID: string; onPress: () => void};

const sectionOf = (row: ListRow) => (row.kind === 'header' ? row.id : row.section);

/** Full-screen Settings page after the VS Code settings editor, over the user settings. */
export function SettingsView(props: {
  visible: boolean;
  initialQuery?: string;
  onClose: () => void;
  onOpenLicenses: () => void;
  onCheckUpdates: () => void;
  /** `key` puts the cursor on that setting. */
  onEditSettingsJson: (key?: string) => void;
  onCommand?: (id: string, args?: CommandArg[]) => void;
}) {
  // Bumped by every configuration write: the rows read the settings.
  const [version, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onConfigurationChange(bump), []);
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const window = useWindowDimensions();
  const landscape = window.width > window.height;
  const [query, setQuery] = useState('');
  const [model, setModel] = useState(cachedSettingsModel);
  const [error, setError] = useState('');
  const [tocOpen, setTocOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const list = useRef<FlatList<ListRow>>(null);

  useEffect(() => {
    // A search is for one visit: one that is left behind would hide every other setting the next time.
    setQuery((props.visible && props.initialQuery) || '');
    setTocOpen(false);
  }, [props.visible, props.initialQuery]);
  useEffect(() => {
    if (!props.visible) {
      return;
    }
    let stale = false;
    setModel(cachedSettingsModel());
    void loadSettingsModel().then(loaded => {
      if (loaded && !stale) {
        setModel(loaded);
      }
    });
    return () => {
      stale = true;
    };
  }, [props.visible]);

  const {visible, onClose, onOpenLicenses, onCheckUpdates} = props;
  const rows = useMemo<ListRow[]>(() => {
    // `version` is a dependency only: @modified and the deprecated filter read the settings.
    const settings: ListRow[] = visible && version >= 0 ? buildRows(model, query) : [];
    const pages: ListRow[] = [{kind: 'header', id: HTML_PREVIEW, label: HTML_PREVIEW, depth: 0}, {kind: 'pages', section: HTML_PREVIEW, label: PAGES}];
    if (query.trim()) {
      return `${HTML_PREVIEW} ${PAGES}`.toLowerCase().includes(query.trim().toLowerCase()) ? [...settings, ...pages] : settings;
    }
    const leave = (then: () => void) => () => {
      onClose();
      then();
    };
    return [
      ...settings,
      ...pages,
      {kind: 'header', id: ABOUT, label: 'About', depth: 0},
      {kind: 'action', section: ABOUT, label: 'Privacy Policy', testID: 'settings-privacy', onPress: () => void openExternal(PRIVACY_URL).catch(() => {})},
      {kind: 'action', section: ABOUT, label: 'Open-source licenses', testID: 'settings-licenses', onPress: leave(onOpenLicenses)},
      {kind: 'action', section: ABOUT, label: 'Check for updates', testID: 'settings-check-updates', onPress: leave(onCheckUpdates)},
    ];
  }, [model, query, version, visible, onClose, onOpenLicenses, onCheckUpdates]);
  const found = useMemo(() => new Set(rows.flatMap(row => (row.kind === 'setting' ? [row.def.key] : []))).size, [rows]);

  const write = (def: SettingDef, value: Json | undefined) => {
    writeSetting(def, value).then(
      () => setError(''),
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );
  };
  const command = (id: string, args?: CommandArg[]) => {
    if (id === OPEN_SETTINGS) {
      setQuery(typeof args?.[0] === 'string' ? args[0] : '');
      return;
    }
    props.onClose();
    props.onCommand?.(id, args);
  };
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined);
  const retries = useRef(0);
  useEffect(() => () => clearTimeout(retry.current), []);
  const jump = (id: string) => {
    setTocOpen(false);
    setCurrent(id);
    retries.current = 0;
    list.current?.scrollToIndex({index: rows.findIndex(row => row.kind === 'header' && row.id === id), animated: false});
  };
  // FlatList refuses a new callback after mount.
  const onViewable = useRef<NonNullable<FlatListProps<ListRow>['onViewableItemsChanged']>>(({viewableItems}) => {
    if (viewableItems[0]) {
      setCurrent(sectionOf(viewableItems[0].item));
    }
  }).current;

  const renderRow = ({item}: {item: ListRow}) => {
    if (item.kind === 'header') {
      return <Text style={[styles.section, item.depth > 0 && styles.subsection]} accessibilityRole="header">{item.label}</Text>;
    }
    if (item.kind === 'pages') {
      return <PageScripts />;
    }
    if (item.kind === 'action') {
      return (
        <Pressable style={styles.link} onPress={item.onPress} accessibilityRole="button" accessibilityLabel={item.label} testID={item.testID}>
          <Text style={styles.label}>{item.label}</Text>
        </Pressable>
      );
    }
    return (
      <SettingItem
        def={item.def}
        onWrite={value => write(item.def, value)}
        onEditJson={props.onEditSettingsJson}
        onSetting={key => setQuery(`@id:${key}`)}
        onCommand={command}
      />
    );
  };

  const toc = (
    <ScrollView style={landscape ? styles.tocSide : styles.tocTop} keyboardShouldPersistTaps="handled">
      {rows.map(row =>
        row.kind === 'header' ? (
          <Pressable
            key={row.id}
            style={[styles.tocItem, {paddingLeft: styles.tocItem.paddingLeft * (row.depth + 1)}]}
            onPress={() => jump(row.id)}
            accessibilityRole="button"
            accessibilityState={{selected: current === row.id}}
            accessibilityLabel={`Go to ${row.label} settings`}>
            <Text style={[styles.tocText, current === row.id && styles.tocTextOn]}>{row.label}</Text>
          </Pressable>
        ) : null,
      )}
    </ScrollView>
  );

  return (
    <SafeModal visible={props.visible} onRequestClose={props.onClose}>
      <View style={styles.page}>
        <View style={styles.header}>
          <Pressable style={styles.icon} onPress={props.onClose} accessibilityRole="button" accessibilityLabel="Close settings">
            <Icon name="arrow-left" size={z(24)} color={tokens.headerFg} />
          </Pressable>
          <Text style={[styles.title, styles.grow]}>Settings</Text>
          <Pressable
            style={styles.icon}
            onPress={() => props.onEditSettingsJson()}
            accessibilityRole="button"
            accessibilityLabel="Edit in settings.json"
            testID="settings-edit-json">
            <Text style={styles.label}>{'{ }'}</Text>
          </Pressable>
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onKeyPress={onEscapeKey(props.onClose)}
          placeholder="Search settings"
          placeholderTextColor={tokens.placeholder}
          accessibilityLabel="Search settings"
          style={styles.search}
        />
        {query.trim() && (found || !rows.some(row => row.kind === 'pages')) ? <Text style={styles.count}>{found === 1 ? '1 Setting Found' : `${found || 'No'} Settings Found`}</Text> : null}
        {error ? <View style={styles.error}><Message text={error} /></View> : null}
        {landscape ? null : (
          <Pressable
            style={styles.tocToggle}
            onPress={() => setTocOpen(!tocOpen)}
            accessibilityRole="button"
            accessibilityState={{expanded: tocOpen}}
            accessibilityLabel="Table of contents">
            <Text style={styles.tocText}>Table of Contents</Text>
            <Icon name={tocOpen ? 'chevron-up' : 'chevron-down'} size={z(18)} color={tokens.fg} />
          </Pressable>
        )}
        <View style={[styles.content, landscape && styles.side]}>
          {landscape || tocOpen ? toc : null}
          <FlatList
            ref={list}
            style={styles.grow}
            data={rows}
            keyExtractor={row => (row.kind === 'header' ? row.id : `${row.section}/${row.kind === 'setting' ? row.def.key : row.label}`)}
            renderItem={renderRow}
            extraData={version}
            initialNumToRender={20}
            keyboardShouldPersistTaps="handled"
            onViewableItemsChanged={onViewable}
            onScrollToIndexFailed={({index, averageItemLength}) => {
              // Rows not measured yet: go near, then to the row once it is rendered.
              list.current?.scrollToOffset({offset: index * averageItemLength, animated: false});
              if (retries.current++ < 5) {
                retry.current = setTimeout(() => list.current?.scrollToIndex({index, animated: false}), 100);
              }
            }}
          />
        </View>
      </View>
    </SafeModal>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    page: {flex: 1, backgroundColor: tokens.bg},
    header: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: z(4)},
    icon: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
    grow: {flex: 1},
    title: {color: tokens.headerFg, fontSize: z(18), fontWeight: '600'},
    search: {
      backgroundColor: tokens.inputBg,
      borderWidth: 1,
      borderColor: tokens.fieldBorder,
      color: tokens.fg,
      minHeight: tap,
      marginHorizontal: z(12),
      paddingHorizontal: z(10),
      borderRadius: 4,
    },
    count: {color: tokens.fgMuted, fontSize: z(12), paddingHorizontal: z(12), paddingTop: z(4)},
    error: {paddingHorizontal: z(12), paddingVertical: z(4)},
    content: {flex: 1},
    side: {flexDirection: 'row'},
    tocToggle: {minHeight: tap, paddingHorizontal: z(12), flexDirection: 'row', alignItems: 'center', gap: z(4)},
    tocSide: {flexGrow: 0, width: z(200), borderRightWidth: 1, borderRightColor: tokens.card},
    tocTop: {flexGrow: 0, maxHeight: '50%', borderBottomWidth: 1, borderBottomColor: tokens.card},
    tocItem: {minHeight: tap, justifyContent: 'center', paddingLeft: z(12)},
    tocText: {color: tokens.fg, fontSize: z(14)},
    tocTextOn: {color: tokens.headerFg, fontWeight: '700'},
    section: {color: tokens.headerFg, fontSize: z(20), fontWeight: '700', paddingHorizontal: z(12), paddingTop: z(16), paddingBottom: z(4)},
    subsection: {fontSize: z(16)},
    label: {color: tokens.fgSoft, fontSize: z(16)},
    link: {
      minHeight: tap,
      justifyContent: 'center',
      paddingHorizontal: z(12),
      marginTop: z(8),
      marginHorizontal: z(12),
      ...box(tokens),
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
  });
