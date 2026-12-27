/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeModal} from '../overlays/SafeModal';
import {useSheet} from '../overlays/sheet';
import {Pressable} from '../Pressable';
import {chartColor} from '../chartColors';
import {Icon} from '../Icon';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {getKeyboardState, getTarget, hide, show, takeModifiers} from './controller';
import {storedLayout} from './customize';
import {deliver, toStroke} from './deliver';
import {useLayout} from './ExtraKeysBar';
import type {Key} from './keys';

// The surface has the focus again only after the dialog window is gone.
const RESTORE_DELAY = 250;
// These open a field of their own: restoring the keyboard would take the focus back from it.
const MOVES_FOCUS = ['actions.find', 'editor.action.startFindReplaceAction', 'brcode.showPalette', 'workbench.action.gotoLine'];

/** The keys that do not fit the bar. Mounted only while open. */
export function MoreSheet({onClose, onCustomize}: {onClose: () => void; onCustomize: () => void}) {
  const sheet = useSheet();
  const styles = useStyles(makeStyles);
  const {themeId} = useChrome();
  const {snippets, more} = useLayout();
  const invalid = !!storedLayout().error;
  // Read before the dialog shows: a WebView page blurs under it and the controller drops its target.
  const [opened] = useState(() => {
    const {surface, visible} = getKeyboardState();
    return {surface, target: getTarget(), keyboard: visible};
  });
  useEffect(() => {
    if (opened.keyboard) {
      hide();
    }
  }, [opened]);

  // The sheet stays mounted, with its dialog gone, until the surface can take a key or the keyboard again.
  const [closing, setClosing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = (later?: () => void, restore = opened.keyboard) => {
    if (!later && !restore) {
      onClose();
      return;
    }
    setClosing(true);
    timer.current = setTimeout(() => {
      later?.();
      if (restore) {
        show();
      }
      onClose();
    }, RESTORE_DELAY);
  };
  const press = (key: Key) => {
    if (key.kind !== 'key' && key.kind !== 'text' && key.kind !== 'snippet') {
      close(undefined, opened.keyboard && !MOVES_FOCUS.includes(key.value));
      deliver(key);
      return;
    }
    const stroke = toStroke(key, takeModifiers());
    const send = () => opened.target?.(stroke);
    // Monaco's textarea is blurred under the dialog, and most keybindings need it focused.
    if (opened.surface === 'editor') {
      close(send);
    } else {
      send();
      close();
    }
  };
  // No keyboard restore: the Customize screen opens over the surface.
  const customize = () => {
    close(undefined, false);
    onCustomize();
  };

  const item = (id: string, label: string, name: string, onPress: () => void) => (
    <Pressable key={id} accessibilityRole="button" accessibilityLabel={name} style={styles.item} onPress={onPress}>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
  const group = (id: React.Key, title: string, items: React.ReactNode, n: number) => (
    <View key={id}>
      <Text accessibilityRole="header" style={[styles.title, {color: chartColor(themeId, n)}]}>
        {title}
      </Text>
      <View style={styles.items}>{items}</View>
    </View>
  );

  return (
    <SafeModal visible={!closing} onRequestClose={() => close()}>
      <Pressable
        feedback={false}
        style={[styles.scrim, sheet.scrim]}
        onPress={() => close()}
        accessibilityRole="button"
        accessibilityLabel="Dismiss more keys"
      >
        <Pressable
          feedback={false}
          style={[styles.card, sheet.card]}
          onPress={() => undefined}
          accessible={false}
          accessibilityLabel="More keys"
        >
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.heading}>
              More keys
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Customize extra keys"
              hitSlop={8}
              style={styles.gear}
              onPress={customize}
            >
              <Icon name="settings-gear" size={20} />
            </Pressable>
          </View>
          <ScrollView>
            {invalid ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Layout invalid, using default. Customize"
                style={styles.notice}
                onPress={customize}
              >
                <Text style={styles.label}>Layout invalid, using default. Customize</Text>
              </Pressable>
            ) : null}
            {more.map(({title, keys}, i) =>
              group(
                i,
                title,
                keys.map(k =>
                  item(k.id, k.label, `${k.kind === 'command' ? 'Run' : 'More key'} ${k.label}`, () => press(k)),
                ),
                i,
              ),
            )}
            {group(
              'snippets',
              'Snippets',
              <>
                {snippets.map(k => item(k.id, k.label, `Snippet ${k.label}`, () => press(k)))}
                {snippets.length ? null : item('none', 'No snippets yet', 'No snippets yet', customize)}
              </>,
              more.length,
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </SafeModal>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    scrim: {flex: 1, justifyContent: 'flex-end', padding: z(16)},
    card: {backgroundColor: tokens.card, borderRadius: 6, padding: z(16), flexShrink: 1},
    notice: {minHeight: tap, justifyContent: 'center'},
    header: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
    heading: {color: tokens.fg, fontWeight: '600', fontSize: z(16)},
    gear: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
    title: {fontWeight: '600', fontSize: z(14), marginVertical: z(8)},
    items: {flexDirection: 'row', flexWrap: 'wrap', gap: z(8)},
    item: {
      minWidth: tap,
      minHeight: tap,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: z(12),
      borderRadius: 4,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.outline,
    },
    label: {color: tokens.fgSoft, fontSize: z(14)},
  });
