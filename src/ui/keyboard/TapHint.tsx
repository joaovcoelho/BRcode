/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Icon} from '../Icon';
import {Pressable} from '../Pressable';
import {useStyles, type Chrome} from '../shell/useChrome';
import {dismissTapHint, useTapHint} from './controller';

const SHOW_MS = 4000;
const EXPANDED_MS = 8000;
const CARD_GAP = 56;

/** The card above a single tap that did not open the keyboard (openOn doubleTap). */
export function TapHint({onOpenSettings}: {onOpenSettings: () => void}) {
  const styles = useStyles(makeStyles);
  const hint = useTapHint();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [hint?.id]);
  useEffect(() => {
    if (!hint) {
      return;
    }
    const timer = setTimeout(dismissTapHint, expanded ? EXPANDED_MS : SHOW_MS);
    return () => clearTimeout(timer);
  }, [hint, expanded]);
  if (!hint) {
    return null;
  }
  const top = hint.y > CARD_GAP * 2 ? hint.y - CARD_GAP * (expanded ? 2 : 1) : hint.y + CARD_GAP / 2;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View testID="tap-hint" accessibilityLiveRegion="polite" style={[styles.card, {top}]}>
        <View style={styles.row}>
          <Text style={styles.text}>Tap twice to open the keyboard</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Less about the keyboard tap' : 'More about the keyboard tap'}
            accessibilityState={{expanded}}
            onPress={() => setExpanded(open => !open)}
            hitSlop={12}
            style={styles.more}
          >
            <Text style={styles.moreText}>{expanded ? 'Less' : 'More'}</Text>
            <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={14} />
          </Pressable>
        </View>
        {expanded ? (
          <Text style={styles.detail}>
            You can change this in{' '}
            <Text
              accessibilityRole="link"
              accessibilityLabel="Open the keyboard setting"
              style={styles.link}
              onPress={() => {
                dismissTapHint();
                onOpenSettings();
              }}
            >
              Settings
            </Text>
            .
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    card: {
      position: 'absolute',
      alignSelf: 'center',
      maxWidth: 360,
      marginHorizontal: 16,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: tokens.menuBg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.outline,
      elevation: 6,
    },
    row: {flexDirection: 'row', alignItems: 'center', gap: 8},
    text: {color: tokens.fg, fontSize: z(14), flexShrink: 1},
    more: {flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4, paddingLeft: 4},
    moreText: {color: tokens.fgDim, fontSize: z(13)},
    detail: {color: tokens.fgDim, fontSize: z(13), marginTop: 6},
    link: {color: tokens.link, textDecorationLine: 'underline'},
  });
