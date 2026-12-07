/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useMemo, useState} from 'react';
import {StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Pressable} from '../Pressable';
import type {ChromeTokens} from '../../host/themes';
import {Icon} from '../Icon';
import {SafeModal} from '../overlays/SafeModal';
import {MENU_WIDTH, menuHeight, placeMenu, type Anchor} from './menuPlacement';
import {useShared} from './styles';
import {useChrome} from './useChrome';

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
  const {tokens, z, tap} = useChrome();
  const shared = useShared();
  const styles = useMemo(() => makeStyles(tokens, tap), [tokens, tap]);
  const width = z(MENU_WIDTH);
  const items = menu?.items ?? [];
  const pos = menu ? placeMenu(menu.anchor, {width, height: menuHeight(items.length, tap)}, screen) : null;
  return (
    <SafeModal visible={!!menu} onRequestClose={onClose}>
      <Pressable feedback={false} style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss menu">
        {pos ? (
          <Pressable
            feedback={false}
            style={[styles.menu, {width}, pos]}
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
                {item.checked ? <Icon name="check" size={z(16)} color={tokens.menuFg} /> : <View />}
              </Pressable>
            ))}
          </Pressable>
        ) : null}
      </Pressable>
    </SafeModal>
  );
}

const makeStyles = (tokens: ChromeTokens, tap: number) =>
  StyleSheet.create({
    scrim: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
    menu: {position: 'absolute', backgroundColor: tokens.menuBg, borderRadius: 4, paddingVertical: 4},
    row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: tap},
  });
