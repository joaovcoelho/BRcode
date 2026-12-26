/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View, type HostInstance} from 'react-native';
import {kill, list, setActive, show, subscribe, type TerminalEntry} from '../../host/terminals';
import {Icon} from '../Icon';
import type {PanelTabId} from '../panelHost';
import {Pressable} from '../Pressable';
import {DropTray, useTrayAnchor} from './DropTray';
import {useChrome, useStyles, type Chrome} from './useChrome';

/** Opens or closes the panel when the registry asks to show or hide a terminal. */
export function useTerminalPanelRequests(
  panelTab: PanelTabId,
  setPanelOpen: (next: boolean | ((open: boolean) => boolean)) => void,
  setPanelTab: (tab: PanelTabId) => void,
): void {
  useEffect(
    () =>
      subscribe(event => {
        if (event.type === 'show') {
          setPanelOpen(true);
          setPanelTab('terminal');
        } else if (event.type === 'hide') {
          // Another panel tab in front means the terminal is not on screen to hide.
          setPanelOpen(open => open && panelTab !== 'terminal');
        }
      }),
    [panelTab, setPanelOpen, setPanelTab],
  );
}

function close(entry: TerminalEntry): void {
  if (entry.active) {
    const shown = list().filter(other => !other.hidden);
    const at = shown.indexOf(entry);
    const next = shown[at + 1] ?? shown[at - 1];
    // Before the kill, so the view moves to the neighbour and never goes blank.
    if (at >= 0 && next) {
      setActive(next.id);
    }
  }
  kill(entry.id).catch(() => {});
}

export function TerminalTabs({onNew}: {onNew: () => void}) {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const [, setVersion] = useState(0);
  const tray = useTrayAnchor();
  const hiddenRef = useRef<HostInstance>(null);
  // Entries change in place, so a counter drives the re-render.
  useEffect(
    () =>
      subscribe(event => {
        if (event.type !== 'output') {
          setVersion(version => version + 1);
        }
      }),
    [],
  );
  const entries = list();
  const hidden = entries.filter(entry => entry.hidden);

  const closeButton = (entry: TerminalEntry) => (
    <Pressable
      onPress={() => {
        if (entry.hidden && hidden.length === 1) {
          tray.close();
        }
        close(entry);
      }}
      style={styles.button}
      accessibilityRole="button"
      accessibilityLabel={`Close terminal ${entry.name}`}
    >
      <Icon name="close" size={z(16)} color={tokens.iconMuted} />
    </Pressable>
  );

  return (
    <View testID="terminal-tabs" style={styles.bar}>
      <ScrollView horizontal style={styles.scroll} contentContainerStyle={styles.row}>
        {entries
          .filter(entry => !entry.hidden)
          .map(entry => (
            <View key={entry.id} style={[styles.tab, entry.active && styles.tabActive]}>
              <Pressable
                onPress={() => setActive(entry.id)}
                style={styles.hit}
                accessibilityRole="tab"
                accessibilityLabel={`Terminal tab ${entry.name}`}
                accessibilityState={{selected: entry.active}}
              >
                <Text style={styles.label} numberOfLines={1}>
                  {entry.name}
                </Text>
              </Pressable>
              {closeButton(entry)}
            </View>
          ))}
      </ScrollView>
      {hidden.length ? (
        <Pressable
          ref={hiddenRef}
          onPress={() => tray.open(hiddenRef.current)}
          style={styles.button}
          accessibilityRole="button"
          accessibilityLabel="Hidden terminals"
        >
          <Text style={styles.label}>{hidden.length} hidden</Text>
        </Pressable>
      ) : null}
      <Pressable onPress={onNew} style={styles.button} accessibilityRole="button" accessibilityLabel="New terminal">
        <Text style={styles.plus}>+</Text>
      </Pressable>
      <DropTray anchor={hidden.length ? tray.anchor : null} label="Hidden terminals" onClose={tray.close}>
        {hidden.map(entry => (
          <View key={entry.id} style={styles.trayRow}>
            <Pressable
              onPress={() => {
                tray.close();
                show(entry.id);
              }}
              style={styles.trayHit}
              accessibilityRole="button"
              accessibilityLabel={`Show terminal ${entry.name}`}
            >
              <Text style={styles.label} numberOfLines={1}>
                {entry.name}
              </Text>
            </Pressable>
            {closeButton(entry)}
          </View>
        ))}
      </DropTray>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    bar: {flexDirection: 'row', alignItems: 'center'},
    scroll: {flex: 1},
    row: {alignItems: 'center', paddingHorizontal: z(4), gap: z(4)},
    tab: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingLeft: z(10),
      backgroundColor: tokens.tabInactive,
      borderColor: tokens.tabBorder,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 4,
    },
    tabActive: {backgroundColor: tokens.tabActive, borderColor: tokens.accent},
    hit: {maxWidth: z(140), minWidth: tap, minHeight: tap, justifyContent: 'center'},
    button: {minWidth: tap, minHeight: tap, paddingHorizontal: z(8), alignItems: 'center', justifyContent: 'center'},
    label: {color: tokens.tabFg, fontSize: z(13)},
    plus: {color: tokens.fg, fontSize: z(20)},
    trayRow: {flexDirection: 'row', alignItems: 'center'},
    trayHit: {flex: 1, minHeight: tap, paddingHorizontal: z(16), justifyContent: 'center'},
  });
