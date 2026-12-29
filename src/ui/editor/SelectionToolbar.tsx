/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useEffect, useState} from 'react';
import {BackHandler, ScrollView, StyleSheet, Text, View} from 'react-native';
import type {Group, MenuActionDTO} from '../monaco/protocol';
import {Pressable} from '../Pressable';
import {useStyles, type Chrome} from '../shell/useChrome';

/** The selection the page reported: its top and bottom in the editor's own px. */
export type SelectionMenu = {top: number; bottom: number; hasSelection: boolean; actions: MenuActionDTO[]; group?: Group};

const GAP = 8;
/** Below the selection the bar must also clear the handles. */
const HANDLE_ROOM = 32;

/** Above the selection; below it when there is no room; at the top when the selection fills the editor. */
export function toolbarTop(menu: {top: number; bottom: number}, bar: number, height: number): number {
  const above = menu.top - bar - GAP;
  if (above >= 0) {
    return above;
  }
  const below = menu.bottom + HANDLE_ROOM;
  return below + bar <= height ? below : 0;
}

type Props = {
  menu: SelectionMenu;
  /** The editor's height. */
  height: number;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
  onAction: (id: string) => void;
};

/**
 * The editor's touch selection bar and its More list. Both are plain views over the WebView, not a modal,
 * and no button is focusable: the WebView keeps Android focus, so the keyboard state does not change.
 */
export function SelectionToolbar({menu, height, onCut, onCopy, onPaste, onSelectAll, onAction}: Props) {
  const styles = useStyles(makeStyles);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!more) {
      return;
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setMore(false);
      return true;
    });
    return () => back.remove();
  }, [more]);

  const button = (label: string, onPress: () => void, style = styles.button) => (
    <Pressable
      key={label}
      focusable={false}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={style}
    >
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );

  if (more) {
    return (
      <View style={styles.sheetLayer}>
        <Pressable
          feedback={false}
          focusable={false}
          accessibilityRole="button"
          accessibilityLabel="Close more actions"
          onPress={() => setMore(false)}
          style={styles.scrim}
        />
        <ScrollView style={styles.sheet} keyboardShouldPersistTaps="always">
          {menu.actions.map(action => button(action.label, () => onAction(action.id), styles.item))}
        </ScrollView>
      </View>
    );
  }
  return (
    <View pointerEvents="box-none" style={[styles.row, {top: toolbarTop(menu, styles.button.height, height)}]}>
      <View style={styles.bar}>
        {menu.hasSelection ? button('Cut', onCut) : null}
        {menu.hasSelection ? button('Copy', onCopy) : null}
        {button('Paste', onPaste)}
        {button('Select All', onSelectAll)}
        {menu.actions.length ? button('More', () => setMore(true)) : null}
      </View>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    row: {position: 'absolute', left: 0, right: 0, alignItems: 'center'},
    bar: {
      flexDirection: 'row',
      backgroundColor: tokens.card,
      borderColor: tokens.outline,
      borderWidth: 1,
      borderRadius: 8,
      overflow: 'hidden',
      elevation: 6,
    },
    button: {height: tap, paddingHorizontal: 14, justifyContent: 'center'},
    label: {color: tokens.fg, fontSize: z(14)},
    sheetLayer: {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'flex-end'},
    scrim: {position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: tokens.scrim},
    sheet: {flexGrow: 0, maxHeight: '80%', backgroundColor: tokens.card, borderTopWidth: 1, borderTopColor: tokens.outline},
    item: {height: tap, paddingHorizontal: 16, justifyContent: 'center'},
  });
