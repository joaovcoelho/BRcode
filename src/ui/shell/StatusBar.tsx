/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useMemo, useRef } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View, type ViewInstance } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { SHOW_PALETTE_COMMAND_ID } from '../../host/workbench';
import { BUILTIN_STATUS_ITEMS } from '../../services/statusEntries';
import { STATUS_BAR_HEIGHT } from '../layout';
import type { PictureInfo } from '../ImagePreview';
import { setBubbleObstacle } from '../overlays/bubble';
import { languageLabel } from '../languageOf';
import { StatusEntries } from '../StatusEntries';
import { SyncStatus } from '../SyncStatus';
import { REMOTE_BUTTON_WIDTH, RemoteButton } from '../remote/RemoteButton';
import { ActionTray, useActionTray } from './DropTray';
import { StatusItem } from './StatusItem';
import { useHiddenStatusItems } from './useStatusHidden';

type Props = {
  tokens: ChromeTokens;
  hasFile: boolean;
  /** The picture on screen: its size in pixels and in bytes. */
  picture?: PictureInfo | null;
  line: number;
  col: number;
  dirty: boolean;
  wrapOn: boolean;
  fontSize: number;
  lang: string;
  branch: string | null;
  onCommand: (id: string) => void;
};

type BuiltinId = (typeof BUILTIN_STATUS_ITEMS)[number]['id'];

export function StatusBar({ tokens, hasFile, picture, line, col, dirty, wrapOn, fontSize, lang, branch, onCommand }: Props) {
  const { hidden, setItemHidden } = useHiddenStatusItems();
  const menu = useActionTray();
  const styles = useMemo(() => makeStyles(tokens), [tokens]);
  const bar = useRef<ViewInstance>(null);
  // Held upright, the drawer's dimmed area covers this bar, so a bubble may too.
  const { width, height } = useWindowDimensions();
  const beside = width > height;
  const clear = () => {
    if (beside) {
      bar.current?.measureInWindow((x, y, w, h) => setBubbleObstacle('status', { x, y, width: w, height: h }));
    }
  };
  useEffect(() => () => setBubbleObstacle('status', null), [beside]);
  const builtin: Array<{ id: BuiltinId; text: string; show: boolean; command?: [label: string, id: string] }> = [
    { id: 'brcode.position', text: `Ln ${line}, Col ${col}`, show: hasFile, command: ['Go to Line', 'workbench.action.gotoLine'] },
    { id: 'brcode.saved', text: dirty ? 'Modified' : 'Saved', show: hasFile },
    { id: 'brcode.wrap', text: wrapOn ? 'Wrap' : 'No wrap', show: true, command: ['Toggle Word Wrap', 'editor.action.toggleWordWrap'] },
    { id: 'brcode.fontSize', text: `${fontSize}px`, show: true },
    { id: 'brcode.language', text: languageLabel(lang), show: hasFile, command: ['Command Palette', SHOW_PALETTE_COMMAND_ID] },
    { id: 'brcode.branch', text: branch ?? '', show: !!branch, command: ['Command Palette', SHOW_PALETTE_COMMAND_ID] },
  ];
  const item = (id: BuiltinId) => {
    const entry = builtin.find((b) => b.id === id)!;
    if (!entry.show || hidden.includes(id)) {
      return null;
    }
    const run = entry.command ? () => onCommand(entry.command![1]) : undefined;
    return (
      <StatusItem
        key={id}
        label={`Status: ${entry.text}`}
        text={entry.text}
        onPress={run}
        onMenu={(target) =>
          menu.open(target, [
            ...(run ? [{ label: entry.command![0], onPress: run }] : []),
            { label: 'Hide', onPress: () => setItemHidden(id, true) },
          ])
        }
      />
    );
  };
  const entries = { hidden, openMenu: menu.open, onHide: (id: string) => setItemHidden(id, true) };
  return (
    <View testID="part-status" ref={bar} collapsable={false} onLayout={clear} style={styles.statusBar}>
      <ScrollView horizontal style={styles.scroll} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {picture ? [picture.pixels, picture.size].map((text) => <StatusItem key={text} label={`Status: ${text}`} text={text} onMenu={() => {}} />) : null}
        {item('brcode.position')}
        {item('brcode.saved')}
        <StatusEntries alignLeft {...entries} />
        <StatusEntries alignLeft={false} {...entries} />
        {item('brcode.wrap')}
        {item('brcode.fontSize')}
        {item('brcode.language')}
        {item('brcode.branch')}
        <SyncStatus />
      </ScrollView>
      <RemoteButton tokens={tokens} />
      <ActionTray tray={menu} label="Status item menu" />
    </View>
  );
}

const makeStyles = (tokens: ChromeTokens) =>
  StyleSheet.create({
    statusBar: {
      height: STATUS_BAR_HEIGHT,
      backgroundColor: tokens.status,
    },
    // Room for the remote button at the left end.
    scroll: {marginLeft: REMOTE_BUTTON_WIDTH},
    row: {
      flexGrow: 1,
      justifyContent: 'space-between',
      gap: 10,
      paddingHorizontal: 12,
      height: STATUS_BAR_HEIGHT,
      alignItems: 'center',
    },
  });
