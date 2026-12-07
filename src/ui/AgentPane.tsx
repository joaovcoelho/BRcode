/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {RowInfo} from '../host/extensions';
import {ExtensionIcon, ExtensionViewGroups, type ViewRow} from './WebviewViewsPane';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

const AGENT_CATEGORIES = ['ai', 'chat'];

const isAgent = (info?: RowInfo) => !!info?.categories.some(c => AGENT_CATEGORIES.includes(c.toLowerCase()));

/** The Agent drawer: extensions categorised AI or Chat, one card each with a button per view. */
export function AgentPane({onOpen, onShowExtensions}: {onOpen: (view: ViewRow) => void; onShowExtensions: () => void}) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <ExtensionViewGroups
      onShowExtensions={onShowExtensions}
      emptyText="No agent extensions installed"
      accept={isAgent}
      renderGroup={g => (
        <View testID={`agent-card-${g.extensionId}`} style={styles.card}>
          <View style={styles.head}>
            <ExtensionIcon uri={g.info?.icon} size={z(32)} />
            <View style={styles.grow}>
              <Text numberOfLines={1} style={styles.name}>
                {g.name}
              </Text>
              <Text numberOfLines={1} style={styles.muted}>
                {g.extensionId.split('.')[0]}
              </Text>
            </View>
          </View>
          {g.views.map(v => (
            <Pressable
              key={v.viewType}
              testID={`${v.tree ? 'tree' : 'webview'}-provider-${v.viewType}`}
              accessibilityRole="button"
              accessibilityLabel={`Open view ${v.title}`}
              style={styles.button}
              onPress={() => onOpen(v)}>
              <Text style={styles.text}>{v.title}</Text>
            </Pressable>
          ))}
        </View>
      )}
    />
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    card: {
      margin: z(12),
      marginBottom: 0,
      padding: z(12),
      gap: z(8),
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
    head: {flexDirection: 'row', alignItems: 'center', gap: z(12)},
    grow: {flex: 1},
    name: {color: tokens.fgDim, fontSize: z(14), fontWeight: '600'},
    muted: {color: tokens.fgMuted, fontSize: z(13)},
    text: {color: tokens.fgDim, fontSize: z(13)},
    button: {
      minHeight: tap,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
    },
  });
