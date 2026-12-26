/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Json } from '../../core/commands';
import { Icon } from '../Icon';
import { Pressable } from '../Pressable';
import { useStyles, type Chrome } from '../shell/useChrome';
import { dismissHint, parseHintText, useHint } from './hint';

const SHOW_MS = 4000;
const EXPANDED_MS = 8000;
const CARD_GAP = 56;

/** The window's one hint card (overlays/hint.ts); never blocks touches outside the card. */
export function HintLayer({ onCommand }: { onCommand: (id: string, args?: Json[]) => void }) {
  const styles = useStyles(makeStyles);
  const hint = useHint();
  const [expanded, setExpanded] = useState(false);
  // Hints carry window y; the layer may start below a safe-area inset.
  const [layerTop, setLayerTop] = useState(0);
  const layer = useRef<React.ComponentRef<typeof View>>(null);
  useEffect(() => setExpanded(false), [hint?.id]);
  useEffect(() => {
    if (!hint) {
      return;
    }
    const shown = hint.durationMs ?? SHOW_MS;
    const timer = setTimeout(
      () => dismissHint(hint.id),
      expanded ? Math.max(shown, EXPANDED_MS) : shown,
    );
    return () => clearTimeout(timer);
  }, [hint, expanded]);
  const y = (hint?.y ?? 0) - layerTop;
  const top = y > CARD_GAP * 2 ? y - CARD_GAP * (expanded ? 2 : 1) : y + CARD_GAP / 2;
  return (
    <View
      pointerEvents="box-none"
      style={StyleSheet.absoluteFill}
      ref={layer}
      onLayout={() => layer.current?.measureInWindow((_x, windowY) => setLayerTop(windowY))}
    >
      {hint ? (
        <View testID="hint" accessibilityLiveRegion="polite" style={[styles.card, { top }]}>
          <View style={styles.row}>
            <Text style={styles.text}>{hint.message}</Text>
            {hint.more ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={expanded ? 'Show less' : 'Show more'}
                accessibilityState={{ expanded }}
                onPress={() => setExpanded((open) => !open)}
                hitSlop={12}
                style={styles.more}
              >
                <Text style={styles.moreText}>{expanded ? 'Less' : 'More'}</Text>
                <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={14} />
              </Pressable>
            ) : null}
          </View>
          {expanded && hint.more ? (
            <Text style={styles.detail}>
              {parseHintText(hint.more).map((part, i) =>
                part.command ? (
                  <Text
                    key={i}
                    accessibilityRole="link"
                    style={styles.link}
                    onPress={() => {
                      dismissHint(hint.id);
                      onCommand(part.command!, part.args);
                    }}
                  >
                    {part.text}
                  </Text>
                ) : (
                  part.text
                ),
              )}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ tokens, z }: Chrome) =>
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
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    text: { color: tokens.fg, fontSize: z(14), flexShrink: 1 },
    more: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      paddingVertical: 4,
      paddingLeft: 4,
    },
    moreText: { color: tokens.fgDim, fontSize: z(13) },
    detail: { color: tokens.fgDim, fontSize: z(13), marginTop: 6 },
    link: { color: tokens.link, textDecorationLine: 'underline' },
  });
