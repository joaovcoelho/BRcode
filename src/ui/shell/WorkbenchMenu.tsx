/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeModal } from '../overlays/SafeModal';
import { useSheet } from '../overlays/sheet';
import { shared } from './styles';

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
  onGoToLine,
  onCloseFolder,
}: Props) {
  const items: Array<[string, () => void]> = [
    ['Save', onSave],
    ['New file', onNewFile],
    ['Rename', onRename],
    ['Copy', onCopy],
    ['Delete', onDelete],
    ['Find', onFind],
    ['Replace', onReplace],
    ['Search in Files', onSearchInFiles],
    ['Go to File', onGoToFile],
    ['Settings', onSettings],
    ['Go to Line', onGoToLine],
    ['Close folder', onCloseFolder],
  ];
  const sheet = useSheet();
  const Body = sheet.agent ? ScrollView : View;
  return (
    <SafeModal visible={visible} onRequestClose={onClose}>
      <Pressable style={sheet.scrim ?? styles.menuScrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss menu">
        <Body style={[styles.menu, sheet.card]}>
          {items.map(([label, action]) => (
            <Pressable
              key={label}
              style={shared.menuRow}
              onPress={() => {
                onClose();
                action();
              }}
              accessibilityRole="button"
              accessibilityLabel={label}
            >
              <Text style={shared.menuLabel}>{label}</Text>
            </Pressable>
          ))}
        </Body>
      </Pressable>
    </SafeModal>
  );
}

const styles = StyleSheet.create({
  menuScrim: {
    flex: 1,
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 48,
    paddingRight: 8,
  },
  menu: { backgroundColor: '#3c3c3c', minWidth: 200, borderRadius: 4, paddingVertical: 4 },
});
