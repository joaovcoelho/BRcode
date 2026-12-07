/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ChromeTokens } from '../../host/themes';
import { Icon } from '../Icon';
import type { IconName } from '../icons';
import { SafeModal } from '../overlays/SafeModal';
import { useSheet } from '../overlays/sheet';
import { useShared } from './styles';
import { useChrome, type Chrome } from './useChrome';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSave: () => void;
  onNewFile: () => void;
  onRename: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onFind: () => void;
  onReplace: () => void;
  onSearchInFiles: () => void;
  onGoToFile: () => void;
  onSettings: () => void;
  onStatusItems: () => void;
  onGoToLine: () => void;
  onCloseFolder: () => void;
};

export function WorkbenchMenu({
  visible,
  onClose,
  onSave,
  onNewFile,
  onRename,
  onCopy,
  onDelete,
  onFind,
  onReplace,
  onSearchInFiles,
  onGoToFile,
  onSettings,
  onStatusItems,
  onGoToLine,
  onCloseFolder,
}: Props) {
  const tiles: Array<[string, IconName, () => void]> = [
    ['Save', 'save', onSave],
    ['New file', 'new-file', onNewFile],
    ['Find', 'search', onFind],
    ['Go to File', 'go-to-file', onGoToFile],
  ];
  const groups: Array<[string, Array<[string, () => void]>]> = [
    ['FILE', [['Rename', onRename], ['Copy', onCopy], ['Delete', onDelete]]],
    ['SEARCH', [['Replace', onReplace], ['Search in Files', onSearchInFiles], ['Go to Line', onGoToLine]]],
    ['APP', [['Settings', onSettings], ['Status Bar Items', onStatusItems], ['Close folder', onCloseFolder]]],
  ];
  const sheet = useSheet();
  const {tokens, z} = useChrome();
  const shared = useShared();
  const styles = useMemo(() => makeStyles(tokens, z), [tokens, z]);
  const run = (action: () => void) => () => {
    onClose();
    action();
  };
  return (
    <SafeModal visible={visible} onRequestClose={onClose}>
      <Pressable style={sheet.scrim ?? styles.menuScrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss menu">
        <Pressable style={[styles.menu, sheet.card]} onPress={() => undefined} accessible={false} accessibilityLabel="Menu">
          {sheet.agent ? <View style={styles.handle} accessible={false} importantForAccessibility="no" /> : null}
          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
            <View style={styles.tiles}>
              {tiles.map(([label, icon, action]) => (
                <Pressable key={label} style={styles.tile} onPress={run(action)} accessibilityRole="button" accessibilityLabel={label}>
                  <Icon name={icon} size={z(22)} />
                  <Text style={styles.tileLabel}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {groups.map(([title, rows]) => (
              <View key={title}>
                <Text style={styles.groupTitle}>{title}</Text>
                {rows.map(([label, action]) => (
                  <Pressable key={label} style={shared.menuRow} onPress={run(action)} accessibilityRole="button" accessibilityLabel={label}>
                    <Text style={shared.menuLabel}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </ScrollView>
        </Pressable>
      </Pressable>
    </SafeModal>
  );
}

const makeStyles = (tokens: ChromeTokens, z: Chrome['z']) =>
  StyleSheet.create({
    menuScrim: {
      flex: 1,
      justifyContent: 'flex-start',
      alignItems: 'flex-end',
      paddingTop: z(48),
      paddingRight: z(8),
    },
    menu: { backgroundColor: tokens.menuBg, minWidth: z(260), borderRadius: 4, paddingVertical: 4 },
    scroll: { flexGrow: 0 },
    handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: tokens.handle, marginVertical: 8 },
    tiles: { flexDirection: 'row', gap: z(8), paddingHorizontal: z(12), paddingTop: 4 },
    tile: {
      flex: 1,
      minHeight: z(64),
      borderRadius: 8,
      backgroundColor: tokens.menuTile,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      paddingHorizontal: 4,
    },
    tileLabel: { color: tokens.menuFg, fontSize: z(12), textAlign: 'center' },
    groupTitle: {
      color: tokens.menuTitle,
      fontSize: z(11),
      fontWeight: '600',
      letterSpacing: 0.5,
      paddingHorizontal: z(16),
      paddingTop: z(12),
      paddingBottom: 2,
    },
  });
