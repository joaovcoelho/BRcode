/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View, type GestureResponderEvent} from 'react-native';
import {getConfiguration} from '../../host/configuration';
import {Icon} from '../Icon';
import {EXTRA_KEYS_HEIGHT} from '../layout';
import {Pressable} from '../Pressable';
import {useStyles, type Chrome} from '../shell/useChrome';
import {useConfigVersion} from '../shell/useConfigVersion';
import {barVisible, lockModifier, useKeyboardState, type ModifierState} from './controller';
import {deliver} from './deliver';
import type {Key, Modifier} from './keys';
import {validateLayout} from './layout';

const ROW_HEIGHT = EXTRA_KEYS_HEIGHT / 2;
const DEAD_ZONE = 8;
const REPEAT_SLOWEST = 200;
const REPEAT_FASTEST = 40;

/** `openBrace` reads "Key Open brace". Never the glyph: a screen reader skips most symbols. */
function keyName(id: string, label: string): string {
  // A user-made key has a generated id; its label is the name the user gave it.
  if (id.startsWith('custom-')) {
    return `Key ${label}`;
  }
  const words = id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/-/g, ' ').toLowerCase();
  return `Key ${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

export function useLayout() {
  useConfigVersion();
  try {
    return validateLayout(getConfiguration('brcode.extraKeys.layout')).layout;
  } catch {
    return validateLayout(undefined).layout; // no services yet
  }
}

const NAV_ICON = 16;
// Owner choice 12-26: light green keys on a greenish black, in every theme; user settings override both.
const DEFAULT_BG = '#0f1f14';
const DEFAULT_FG = '#9cf29c';
const HEX = /^#[0-9a-fA-F]{6}$/;

function colour(id: string, fallback: string): string {
  try {
    const value = getConfiguration(id);
    return typeof value === 'string' && HEX.test(value) ? value : fallback;
  } catch {
    return fallback; // no services yet
  }
}

/** brcode.extraKeys.background/foreground as #rrggbb; a pressed key shows the foreground at 20%. */
export function useBarColours(): {bg: string; fg: string; pressed: string} {
  useConfigVersion();
  const fg = colour('brcode.extraKeys.foreground', DEFAULT_FG);
  return {bg: colour('brcode.extraKeys.background', DEFAULT_BG), fg, pressed: `${fg}33`};
}
const ARROW = /^[←↑→↓]$/;

/** Drag from the key to send arrows along the dominant axis, faster the farther the finger is. */
function NavKey({nav}: {nav: Key}) {
  const styles = useStyles(makeStyles);
  const colours = useBarColours();
  const drag = useRef<{x: number; y: number; dir?: string; distance: number; timer?: ReturnType<typeof setTimeout>}>({
    x: 0,
    y: 0,
    distance: 0,
  });
  const [active, setActive] = useState(false);
  const stop = () => {
    clearTimeout(drag.current.timer);
    drag.current.dir = undefined;
  };
  useEffect(() => stop, []);
  const fire = () => {
    const {dir, distance} = drag.current;
    if (dir) {
      deliver({id: nav.id, label: dir, kind: 'key', value: dir});
      const interval = Math.max(REPEAT_FASTEST, REPEAT_SLOWEST - (distance - DEAD_ZONE) * 4);
      drag.current.timer = setTimeout(fire, interval);
    }
  };
  const move = ({nativeEvent}: GestureResponderEvent) => {
    const dx = nativeEvent.pageX - drag.current.x;
    const dy = nativeEvent.pageY - drag.current.y;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    drag.current.distance = Math.abs(horizontal ? dx : dy);
    if (drag.current.distance <= DEAD_ZONE) {
      stop();
      return;
    }
    const dir = horizontal ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : dy > 0 ? 'ArrowDown' : 'ArrowUp';
    if (dir !== drag.current.dir) {
      stop();
      drag.current.dir = dir;
      fire();
    }
  };
  const end = () => {
    stop();
    setActive(false);
  };
  return (
    <View
      accessible
      focusable={false}
      accessibilityRole="button"
      accessibilityLabel={keyName(nav.id, nav.label)}
      accessibilityHint="Drag to move the cursor"
      style={[styles.nav, active && {backgroundColor: colours.pressed}]}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={({nativeEvent}) => {
        drag.current.x = nativeEvent.pageX;
        drag.current.y = nativeEvent.pageY;
        setActive(true);
      }}
      onResponderMove={move}
      onResponderRelease={end}
      onResponderTerminate={end}
    >
      <View style={[styles.navIcon, styles.navUp]}><Icon name="chevron-up" size={NAV_ICON} color={colours.fg} /></View>
      <View style={[styles.navIcon, styles.navLeft]}><Icon name="chevron-left" size={NAV_ICON} color={colours.fg} /></View>
      <View style={[styles.navIcon, styles.navRight]}><Icon name="chevron-right" size={NAV_ICON} color={colours.fg} /></View>
      <View style={[styles.navIcon, styles.navDown]}><Icon name="chevron-down" size={NAV_ICON} color={colours.fg} /></View>
    </View>
  );
}

/** Two rows of keys for the focused surface. No key takes Android focus from it. */
export function ExtraKeysBar({onMore}: {onMore?: () => void}) {
  const styles = useStyles(makeStyles);
  const colours = useBarColours();
  const state = useKeyboardState();
  const layout = useLayout();
  const [pageWidth, setPageWidth] = useState(0);
  if (!barVisible(state)) {
    return null;
  }
  const renderKey = (k: Key) => {
    const mod: ModifierState | undefined = k.kind === 'modifier' ? state.modifiers[k.value as Modifier] : undefined;
    const held = mod !== undefined && mod !== 'off';
    return (
      <Pressable
        key={k.id}
        focusable={false}
        accessibilityRole="button"
        accessibilityLabel={held ? `${keyName(k.id, k.label)}, ${mod}` : keyName(k.id, k.label)}
        accessibilityState={mod ? {selected: held} : undefined}
        accessibilityActions={mod ? [{name: 'lock', label: 'Lock'}] : undefined}
        onAccessibilityAction={
          mod
            ? e => {
                if (e.nativeEvent.actionName === 'lock') {
                  lockModifier(k.value as Modifier);
                }
              }
            : undefined
        }
        onPress={() => (k.kind === 'more' ? onMore?.() : deliver(k))}
        style={({pressed}) => [styles.key, (pressed || held) && {backgroundColor: colours.pressed}]}
      >
        {k.kind === 'keyboard' ? (
          <Icon name="keyboard" size={20} color={colours.fg} />
        ) : k.kind === 'more' ? (
          <Icon name="kebab-vertical" size={20} color={colours.fg} />
        ) : (
          <Text style={[styles.label, {color: colours.fg}, ARROW.test(k.label) && styles.arrow]} numberOfLines={1}>
            {k.label}
          </Text>
        )}
        {mod === 'locked' ? <View testID={`locked-${k.id}`} style={[styles.underline, {backgroundColor: colours.fg}]} /> : null}
      </Pressable>
    );
  };
  return (
    <View testID="extra-keys" style={[styles.bar, {backgroundColor: colours.bg}]}>
      <View style={styles.row}>{layout.row.map(renderKey)}</View>
      <View style={styles.row}>
        <NavKey nav={layout.nav} />
        <ScrollView
          horizontal
          pagingEnabled
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          onLayout={e => setPageWidth(e.nativeEvent.layout.width)}
        >
          {layout.pages.map((page, i) => (
            <View key={i} style={[styles.row, {width: pageWidth}]}>
              {page.map(renderKey)}
            </View>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    bar: {
      height: EXTRA_KEYS_HEIGHT,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.outline,
    },
    row: {flexDirection: 'row', height: ROW_HEIGHT},
    key: {flex: 1, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center'},
    nav: {width: tap, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center'},
    navIcon: {position: 'absolute'},
    navUp: {top: 0, left: (tap - NAV_ICON) / 2},
    navDown: {bottom: 0, left: (tap - NAV_ICON) / 2},
    navLeft: {top: (ROW_HEIGHT - NAV_ICON) / 2, left: 2},
    navRight: {top: (ROW_HEIGHT - NAV_ICON) / 2, right: 2},
    underline: {position: 'absolute', bottom: 4, width: 20, height: 2},
    label: {fontSize: z(14), fontFamily: 'monospace'},
    arrow: {fontSize: z(22)},
  });
