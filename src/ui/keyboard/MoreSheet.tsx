/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useEffect, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeModal} from '../overlays/SafeModal';
import {useSheet} from '../overlays/sheet';
import {Pressable} from '../Pressable';
import {useStyles, type Chrome} from '../shell/useChrome';
import {getKeyboardState, getTarget, hide, show, takeModifiers} from './controller';
import {deliver, toStroke} from './deliver';
import {useLayout} from './ExtraKeysBar';
import type {Key} from './keys';
import {MORE_GROUPS} from './layout';

// The surface has the focus again only after the dialog window is gone.
const RESTORE_DELAY = 250;

/** The keys that do not fit the bar. Mounted only while open. */
export function MoreSheet({onClose, onCustomize}: {onClose: () => void; onCustomize: () => void}) {
  const sheet = useSheet();
  const styles = useStyles(makeStyles);
  const {snippets} = useLayout();
  // Read before the dialog shows: a WebView page blurs under it and the controller drops its target.
  const [opened] = useState(() => ({target: getTarget(), keyboard: getKeyboardState().visible}));
  useEffect(() => {
    if (opened.keyboard) {
      hide();
    }
  }, [opened]);

  const close = () => {
    onClose();
    if (opened.keyboard) {
      setTimeout(show, RESTORE_DELAY);
    }
  };
  const press = (key: Key) => {
    close();
    if (key.kind === 'key' || key.kind === 'text' || key.kind === 'snippet') {
      opened.target?.(toStroke(key, takeModifiers()));
    } else {
      deliver(key);
    }
  };
  const customize = () => {
    close();
    onCustomize();
  };

  const item = (id: string, label: string, name: string, onPress: () => void) => (
    <Pressable key={id} accessibilityRole="button" accessibilityLabel={name} style={styles.item} onPress={onPress}>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
  const group = (title: string, items: React.ReactNode) => (
    <View key={title}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <View style={styles.items}>{items}</View>
    </View>
  );

  return (
    <SafeModal visible onRequestClose={close}>
      <Pressable
        feedback={false}
        style={[styles.scrim, sheet.scrim]}
        onPress={close}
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
          <ScrollView>
            {MORE_GROUPS.map(({title, keys}) =>
              group(
                title,
                keys.map(k =>
                  item(k.id, k.label, `${k.kind === 'command' ? 'Run' : 'More key'} ${k.label}`, () => press(k)),
                ),
              ),
            )}
            {group(
              'Snippets',
              <>
                {snippets.map(k => item(k.id, k.label, `Snippet ${k.label}`, () => press(k)))}
                {snippets.length ? null : item('none', 'No snippets yet', 'No snippets yet', customize)}
                {item('customize', 'Customize', 'Customize', customize)}
              </>,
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
    title: {color: tokens.fg, fontWeight: '600', fontSize: z(14), marginVertical: z(8)},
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
