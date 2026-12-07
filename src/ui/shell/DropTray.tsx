/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {Animated, Easing, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Pressable} from '../Pressable';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {ChromeTokens} from '../../host/themes';
import {Icon} from '../Icon';
import {GUIDE_WIDTH, TreeGuides} from '../TreeGuides';
import {SafeModal} from '../overlays/SafeModal';
import {useShared} from './styles';
import {useChrome} from './useChrome';

/** The pressed button in window coordinates. */
export type TrayAnchor = {x: number; y: number; width: number; height: number};

type Measurable = {measureInWindow?: (done: (x: number, y: number, w: number, h: number) => void) => void} | null;

/** Open state of a tray under a button: `open(ref.current)` measures the button first. */
export function useTrayAnchor() {
  const [anchor, setAnchor] = useState<TrayAnchor | null>(null);
  const open = (target: Measurable) => {
    if (!target?.measureInWindow) {
      setAnchor({x: 0, y: 0, width: 0, height: 0});
      return;
    }
    target.measureInWindow((x, y, width, height) => setAnchor({x, y, width, height}));
  };
  return {anchor, open, close: () => setAnchor(null)};
}

const EDGE = 8;

const MIN_BELOW = 240;

/**
 * Right edge on the anchor's, inside the screen. Under the anchor down to the navigation bar; above it
 * (growing upward) when less than MIN_BELOW fits below and more fits above.
 */
export function placeTray(
  anchor: TrayAnchor,
  width: number,
  screen: {width: number; height: number},
  bottomInset = 0,
  topInset = 0,
): {left: number; top?: number; bottom?: number; maxHeight: number} {
  const left = Math.max(EDGE, Math.min(anchor.x + anchor.width - width, screen.width - width - EDGE));
  const top = anchor.y + anchor.height;
  const below = screen.height - bottomInset - top - EDGE;
  const above = anchor.y - topInset - EDGE;
  if (below < MIN_BELOW && above > below) {
    return {left, bottom: screen.height - anchor.y, maxHeight: Math.max(0, above)};
  }
  return {left, top, maxHeight: Math.max(0, below)};
}

/** A card that unfolds downward from the button that opened it, sized to its rows. */
export function DropTray({
  anchor,
  label,
  onClose,
  children,
}: {
  anchor: TrayAnchor | null;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const screen = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const {tokens, z} = useChrome();
  const styles = useMemo(() => makeStyles(tokens), [tokens]);
  const unfold = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (anchor) {
      unfold.setValue(0);
      Animated.timing(unfold, {toValue: 1, duration: 180, easing: Easing.out(Easing.cubic), useNativeDriver: true}).start();
    }
  }, [anchor, unfold]);
  const width = Math.min(z(TRAY_WIDTH), screen.width - EDGE * 2);
  const pos = anchor ? placeTray(anchor, width, screen, insets.bottom, insets.top) : null;
  return (
    <SafeModal visible={!!anchor} onRequestClose={onClose}>
      <Pressable feedback={false} style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Dismiss menu">
        {pos ? (
          <Animated.View
            accessibilityLabel={label}
            style={[styles.card, {width, ...pos}, {opacity: unfold, transform: [{scaleY: unfold}], transformOrigin: pos.bottom === undefined ? 'top' : 'bottom'}]}>
            <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </Animated.View>
        ) : null}
      </Pressable>
    </SafeModal>
  );
}

export const TRAY_WIDTH = 260;

export type MenuItem = {label: string; onPress: () => void; checked?: boolean};

/** A long-press menu: `open(element, items)` measures the element; items may come in groups. */
export function useActionTray() {
  const tray = useTrayAnchor();
  const [groups, setGroups] = useState<MenuItem[][]>([]);
  const open = (target: Measurable, items: MenuItem[] | MenuItem[][]) => {
    setGroups(Array.isArray(items[0]) ? (items as MenuItem[][]) : [items as MenuItem[]]);
    tray.open(target);
  };
  return {anchor: tray.anchor, groups, open, close: tray.close};
}

/** The tray of a long-press menu: groups split by lines; a row closes the tray, then runs. */
export function ActionTray({tray, label}: {tray: ReturnType<typeof useActionTray>; label: string}) {
  if (!tray.anchor) {
    return null;
  }
  return (
    <DropTray anchor={tray.anchor} label={label} onClose={tray.close}>
      {tray.groups.map((group, g) => (
        <View key={g}>
          {g > 0 ? <TraySeparator /> : null}
          {group.map(item => (
            <TrayRow
              key={item.label}
              title={item.label}
              checked={item.checked}
              onPress={() => {
                tray.close();
                item.onPress();
              }}
            />
          ))}
        </View>
      ))}
    </DropTray>
  );
}

/** One tray row: a command, dimmed when it cannot run now, with a check for a toggle that is on. */
export function TrayRow({
  title,
  onPress,
  checked,
  disabled,
  strong,
  inset,
  guide,
}: {
  title: string;
  onPress: () => void;
  checked?: boolean;
  disabled?: boolean;
  strong?: boolean;
  /** Indented under a menu heading. */
  inset?: boolean;
  /** Tree lines from the menu heading to this row. */
  guide?: {last: boolean};
}) {
  const {tokens, z} = useChrome();
  const shared = useShared();
  const styles = useMemo(() => makeStyles(tokens), [tokens]);
  return (
    <Pressable
      style={[shared.menuRow, styles.row, inset && {paddingLeft: z(INSET)}, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{disabled: !!disabled, ...(checked === undefined ? {} : {checked})}}>
      {guide ? <TreeGuides rails={[]} x={z(GUIDE_X)} tickEnd={z(INSET) - z(6)} last={guide.last} /> : null}
      <Text numberOfLines={1} style={[shared.menuLabel, styles.grow, strong && styles.strong]}>
        {title}
      </Text>
      {checked ? <Icon name="check" size={z(16)} color={tokens.menuFg} /> : null}
    </Pressable>
  );
}

const GUIDE_X = 24;
const INSET = 40;

/** A line between groups; under a menu heading it starts at the rows' text and the tree rail runs through it. */
export function TraySeparator({nested}: {nested?: boolean}) {
  const {tokens, z} = useChrome();
  const styles = useMemo(() => makeStyles(tokens), [tokens]);
  return (
    <View accessible={false} importantForAccessibility="no" style={styles.separatorBox}>
      {nested ? <View testID="indent-guide" style={[styles.rail, {left: z(GUIDE_X)}]} /> : null}
      <View style={[styles.separator, nested && {marginLeft: z(INSET)}]} />
    </View>
  );
}

const makeStyles = (tokens: ChromeTokens) =>
  StyleSheet.create({
    scrim: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0},
    card: {
      position: 'absolute',
      backgroundColor: tokens.menuBg,
      borderRadius: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.border,
      paddingVertical: 4,
      overflow: 'hidden',
    },
    scroll: {flexGrow: 0},
    row: {flexDirection: 'row', alignItems: 'center', gap: 8},
    grow: {flex: 1},
    strong: {fontWeight: '600'},
    disabled: {opacity: 0.4},
    separatorBox: {paddingVertical: 4},
    separator: {height: StyleSheet.hairlineWidth, backgroundColor: tokens.border},
    rail: {position: 'absolute', top: 0, bottom: 0, width: GUIDE_WIDTH, backgroundColor: tokens.guide},
  });

