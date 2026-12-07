/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';
import {Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Icon} from '../Icon';
import {SafeModal} from '../overlays/SafeModal';
import {MENU_ROW, MENU_WIDTH, menuHeight, placeMenu, type Anchor} from './menuPlacement';
import {shared} from './styles';

export type MenuItem = {label: string; onPress: () => void; checked?: boolean};
type OpenMenu = {anchor: Anchor; items: MenuItem[]};

/**
 * State of one popup menu. `open` measures the pressed element so the popup sits under it; an element that
 * cannot be measured falls back to the touch x.
 */
export function useAnchoredMenu() {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const open = (
    target: {measureInWindow?: (done: (x: number, y: number, w: number, h: number) => void) => void} | null,
    items: MenuItem[],
    touchX?: number,
  ) => {
    if (!target?.measureInWindow) {
      setMenu({anchor: {x: touchX ?? 0, top: 0, bottom: 0}, items});
      return;
    }
    target.measureInWindow((x, y, _w, h) => setMenu({anchor: {x: touchX ?? x, top: y, bottom: y + h}, items}));
  };
  return {menu, open, close: () => setMenu(null)};
}

/** Small popup near a long press (tab, status item). `label` names the container for accessibility. */
export function PopupMenu({menu, label, onClose}: {menu: OpenMenu | null; label: string; onClose: () => void}) {
  const screen = useWindowDimensions();
  const items = menu?.items ?? [];
  const pos = menu ? placeMenu(menu.anchor, {width: MENU_WIDTH, height: menuHeight(items.length)}, screen) : null;
  return (
    <SafeModal visible={!!menu} onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss menu">
        {pos ? (
          <Pressable
            style={[styles.menu, pos]}
            onPress={() => undefined}
            accessible={false}
            accessibilityLabel={label}>
            {items.map(item => (
              <Pressable
                key={item.label}
                style={[shared.menuRow, styles.row]}
                onPress={() => {
                  onClose();
                  item.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={item.checked === undefined ? undefined : {checked: item.checked}}>
                <Text style={shared.menuLabel}>{item.label}</Text>
                {item.checked ? <Icon name="check" size={16} /> : <View />}
              </Pressable>
            ))}
          </Pressable>
        ) : null}
      </Pressable>
    </SafeModal>
  );
}

const styles = StyleSheet.create({
  scrim: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
  menu: {position: 'absolute', width: MENU_WIDTH, backgroundColor: '#3c3c3c', borderRadius: 4, paddingVertical: 4},
  row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: MENU_ROW},
});
