/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useMemo} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {ChromeTokens} from '../../host/themes';
import {SafeModal} from '../overlays/SafeModal';
import {useSheet} from '../overlays/sheet';
import {useShared} from './styles';
import {useChrome, type Chrome} from './useChrome';

type Props = {
  visible: boolean;
  onClose: () => void;
  onRunFile: () => void;
  onStartDebugging: () => void;
  onRunAndDebug: () => void;
};

/** Menu of the title bar Run button: opened by its arrow, a long press or the accessibility action. */
export function RunMenu({visible, onClose, onRunFile, onStartDebugging, onRunAndDebug}: Props) {
  const items: Array<[string, () => void]> = [
    ['Run File', onRunFile],
    ['Start Debugging', onStartDebugging],
    ['Run and Debug', onRunAndDebug],
  ];
  const sheet = useSheet();
  const {tokens, z} = useChrome();
  const shared = useShared();
  const styles = useMemo(() => makeStyles(tokens, z), [tokens, z]);
  return (
    <SafeModal visible={visible} onRequestClose={onClose}>
      <Pressable style={sheet.scrim ?? styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss menu">
        <View style={[styles.menu, sheet.card]}>
          {items.map(([label, action]) => (
            <Pressable
              key={label}
              style={shared.menuRow}
              onPress={() => {
                onClose();
                action();
              }}
              accessibilityRole="button"
              accessibilityLabel={label}>
              <Text style={shared.menuLabel}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </Pressable>
    </SafeModal>
  );
}

const makeStyles = (tokens: ChromeTokens, z: Chrome['z']) =>
  StyleSheet.create({
    scrim: {flex: 1, justifyContent: 'flex-start', alignItems: 'flex-end', paddingTop: z(48), paddingRight: z(8)},
    menu: {backgroundColor: tokens.menuBg, minWidth: z(200), borderRadius: 4, paddingVertical: 4},
  });
