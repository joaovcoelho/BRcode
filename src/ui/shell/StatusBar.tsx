/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { SHOW_PALETTE_COMMAND_ID } from '../../host/workbench';
import { BUILTIN_STATUS_ITEMS } from '../../services/statusEntries';
import { STATUS_BAR_HEIGHT } from '../layout';
import { languageLabel } from '../languageOf';
import { StatusEntries } from '../StatusEntries';
import { SyncStatus } from '../SyncStatus';
import { PopupMenu, useAnchoredMenu } from './PopupMenu';
import { StatusItem } from './StatusItem';
import { useChrome, type Chrome } from './useChrome';
import { useHiddenStatusItems } from './useStatusHidden';

type Props = {
  tokens: ChromeTokens;
  hasFile: boolean;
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

export function StatusBar({ tokens, hasFile, line, col, dirty, wrapOn, fontSize, lang, branch, onCommand }: Props) {
  const { hidden, setItemHidden } = useHiddenStatusItems();
  const menu = useAnchoredMenu();
  const { z } = useChrome();
  const styles = useMemo(() => makeStyles(tokens, z), [tokens, z]);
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
        onMenu={(target, touchX) =>
          menu.open(
            target,
            [...(run ? [{ label: entry.command![0], onPress: run }] : []), { label: 'Hide', onPress: () => setItemHidden(id, true) }],
            touchX,
          )
        }
      />
    );
  };
  const entries = { hidden, openMenu: menu.open, onHide: (id: string) => setItemHidden(id, true) };
  return (
    <View testID="part-status" style={styles.statusBar}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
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
      <PopupMenu menu={menu.menu} label="Status item menu" onClose={menu.close} />
    </View>
  );
}

const makeStyles = (tokens: ChromeTokens, z: Chrome['z']) =>
  StyleSheet.create({
    statusBar: {
      minHeight: z(STATUS_BAR_HEIGHT),
      backgroundColor: tokens.status,
    },
    row: {
      flexGrow: 1,
      justifyContent: 'space-between',
      gap: z(10),
      paddingHorizontal: z(12),
      minHeight: z(STATUS_BAR_HEIGHT),
      alignItems: 'center',
    },
  });
