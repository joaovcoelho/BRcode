/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View, type HostInstance} from 'react-native';
import {kill, list, setActive, show, subscribe, type TerminalEntry} from '../../host/terminals';
import {Icon} from '../Icon';
import type {PanelTabId} from '../layout';
import {Pressable} from '../Pressable';
import {DropTray, useTrayAnchor} from './DropTray';
import {middleEllipsis} from './tabLabels';
import {TAB_BOX, TAB_FONT, TAB_HEIGHT, TAB_NAME_MAX, TAB_SHAPE} from './tabShape';
import {useChrome, useStyles, type Chrome} from './useChrome';
import {useTabInSight} from './useTabInSight';

/** A finger's area in the strip; it does not zoom, so the strip keeps its height. */
const TOUCH = 48;
/** The touch areas reach this far over the panel tabs and the terminal: the strip takes 40 dp. */
const OVERLAP = 4;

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

export function TerminalTabs({onNew, open = true}: {onNew: () => void; open?: boolean}) {
  const {tokens, zb} = useChrome();
  const styles = useStyles(makeStyles);
  const [, setVersion] = useState(0);
  const tray = useTrayAnchor();
  const hiddenRef = useRef<HostInstance>(null);
  const tabRefs = useRef<Record<string, HostInstance | null>>({});
  // A shown terminal may already be the active one, and a turned phone changes the width.
  const [shows, setShows] = useState(0);
  const [, setWidth] = useState(0);
  // Entries change in place, so a counter drives the re-render.
  useEffect(
    () =>
      subscribe(event => {
        if (event.type !== 'output') {
          setVersion(version => version + 1);
        }
        if (event.type === 'show') {
          setShows(count => count + 1);
        }
      }),
    [],
  );
  const entries = list();
  const hidden = entries.filter(entry => entry.hidden);
  const active = entries.find(entry => entry.active && !entry.hidden);
  // A shut panel shows no tab, so opening it brings the active one into sight again.
  const strip = useTabInSight(open && active ? String(active.id) : null, shows, 0, key => tabRefs.current[key]);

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
      <Icon name="close" size={zb(16)} color={tokens.iconMuted} />
    </Pressable>
  );

  return (
    <View testID="terminal-tabs" style={styles.bar}>
      <ScrollView
        horizontal
        ref={strip}
        onLayout={event => setWidth(event.nativeEvent.layout.width)}
        style={styles.scroll}
        contentContainerStyle={styles.row}>
        {entries
          .filter(entry => !entry.hidden)
          .map(entry => (
            <View
              key={entry.id}
              ref={node => {
                tabRefs.current[entry.id] = node;
              }}
              style={styles.tab}>
              <View testID="terminal-tab-face" pointerEvents="none" style={[styles.face, entry.active && styles.faceActive]} />
              <Pressable
                onPress={() => setActive(entry.id)}
                style={styles.hit}
                accessibilityRole="tab"
                accessibilityLabel={`Terminal tab ${entry.name}`}
                accessibilityState={{selected: entry.active}}
              >
                <Text style={styles.label} numberOfLines={1} ellipsizeMode="middle">
                  {middleEllipsis(entry.name)}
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
          <Text style={styles.stripText}>{hidden.length} hidden</Text>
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
              <Text style={styles.trayLabel} numberOfLines={1}>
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

const makeStyles = ({tokens, z, zb, tap}: Chrome) =>
  StyleSheet.create({
    bar: {flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, marginVertical: -OVERLAP, zIndex: 1},
    scroll: {flex: 1},
    row: {alignItems: 'center', paddingHorizontal: 4},
    // The slot is the touch height; the face behind it is the tab as drawn.
    tab: {flexDirection: 'row', alignItems: 'center', minHeight: TOUCH, paddingLeft: TAB_SHAPE.paddingLeft, marginRight: TAB_SHAPE.marginRight},
    face: {
      position: 'absolute',
      top: (TOUCH - TAB_HEIGHT) / 2,
      bottom: (TOUCH - TAB_HEIGHT) / 2,
      left: 0,
      right: 0,
      backgroundColor: tokens.tabInactive,
      borderColor: tokens.tabBorder,
      ...TAB_BOX,
    },
    faceActive: {backgroundColor: tokens.tabActive, borderColor: tokens.accent},
    hit: {maxWidth: TAB_NAME_MAX, minWidth: TOUCH, minHeight: TOUCH, justifyContent: 'center'},
    button: {minWidth: TOUCH, minHeight: TOUCH, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center'},
    // The margin makes a large font grow the drawn tab, not spill over it.
    label: {color: tokens.tabFg, fontSize: zb(TAB_FONT), marginVertical: (TOUCH - TAB_HEIGHT) / 2},
    stripText: {color: tokens.tabFg, fontSize: zb(TAB_FONT)},
    plus: {color: tokens.fg, fontSize: zb(20)},
    trayRow: {flexDirection: 'row', alignItems: 'center'},
    trayHit: {flex: 1, minHeight: tap, paddingHorizontal: z(16), justifyContent: 'center'},
    trayLabel: {color: tokens.tabFg, fontSize: z(13)},
  });
