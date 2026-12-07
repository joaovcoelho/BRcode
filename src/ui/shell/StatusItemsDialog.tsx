/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text} from 'react-native';
import {Pressable} from '../Pressable';
import {BUILTIN_STATUS_ITEMS, useStatusEntries} from '../../services/statusEntries';
import {Icon} from '../Icon';
import {CardModal} from '../overlays/CardModal';
import {useShared} from './styles';
import {useChrome} from './useChrome';
import {useHiddenStatusItems} from './useStatusHidden';

/** Checklist of every status bar item; a checked item shows. */
export function StatusItemsDialog({visible, onClose}: {visible: boolean; onClose: () => void}) {
  const {hidden, setItemHidden} = useHiddenStatusItems();
  const shared = useShared();
  const {z} = useChrome();
  const extension = useStatusEntries(s => s.entries);
  const rows = [
    ...BUILTIN_STATUS_ITEMS,
    ...Object.values(extension).map(e => ({id: e.id, label: e.name || e.text})),
  ];
  return (
    <CardModal themed visible={visible} onClose={onClose} title="Status Bar Items">
      {rows.map(row => {
        const shown = !hidden.includes(row.id);
        return (
          <Pressable
            key={row.id}
            style={[shared.menuRow, styles.row]}
            onPress={() => setItemHidden(row.id, shown)}
            accessibilityRole="checkbox"
            accessibilityLabel={row.label}
            accessibilityState={{checked: shown}}>
            <Text style={shared.menuLabel}>{row.label}</Text>
            {shown ? <Icon name="check" size={z(18)} /> : null}
          </Pressable>
        );
      })}
    </CardModal>
  );
}

const styles = StyleSheet.create({row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}});
