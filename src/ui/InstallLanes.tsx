/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {clearFinishedInstalls, useExtensionInstalls, type InstallLane} from '../services/extensionInstalls';
import {Pressable} from './Pressable';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

const LANE = 56;
/** The half lane shows that there are more. */
const LANES_IN_SIGHT = 3.5;
const HEAD = 48;

const COUNTS: [InstallLane['state'], string][] = [['running', 'running'], ['done', 'done'], ['failed', 'failed']];

/** One lane per install or update, under the page and outside its scroll, so moving through the lanes never moves the page. */
export function InstallLanes({pageHeight}: {pageHeight: number}) {
  const lanes = useExtensionInstalls(s => s.lanes);
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  if (!lanes.length) {
    return null;
  }
  const count = (state: InstallLane['state']) => lanes.filter(l => l.state === state).length;
  const title = COUNTS.filter(([state]) => count(state)).map(([state, word]) => `${count(state)} ${word}`).join(', ');
  const room = pageHeight ? pageHeight / 2 - z(HEAD) : Infinity;
  return (
    <View testID="install-lanes" style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title}>{title}</Text>
        {count('running') < lanes.length ? (
          <Pressable style={styles.clear} accessibilityRole="button" accessibilityLabel="Clear finished" onPress={clearFinishedInstalls}>
            <Text style={styles.clearText}>Clear finished</Text>
          </Pressable>
        ) : null}
      </View>
      <ScrollView testID="install-lanes-list" style={{maxHeight: Math.min(LANES_IN_SIGHT * z(LANE), room)}}>
        {lanes.map(lane => (
          <View key={lane.id} testID={`install-${lane.id}`} accessible accessibilityLabel={`${lane.name}, ${lane.text}`} style={styles.lane}>
            <Text numberOfLines={1} style={styles.name}>
              {lane.name}
            </Text>
            <Text style={[styles.text, lane.state === 'failed' && styles.failed]}>{lane.text}</Text>
            {lane.fraction === undefined ? null : (
              <View style={styles.track}>
                <View testID={`install-bar-${lane.id}`} style={[styles.fill, {width: `${Math.round(lane.fraction * 100)}%`}]} />
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const makeStyles = ({tokens, z}: Chrome) =>
  StyleSheet.create({
    card: {backgroundColor: tokens.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tokens.outline},
    head: {minHeight: z(HEAD), flexDirection: 'row', alignItems: 'center', paddingLeft: z(16)},
    title: {flex: 1, color: tokens.fg, fontSize: z(13), fontWeight: '600'},
    clear: {minHeight: 48, minWidth: 48, paddingHorizontal: z(16), justifyContent: 'center'},
    clearText: {color: tokens.link, fontSize: z(13)},
    lane: {minHeight: z(LANE), paddingHorizontal: z(16), paddingVertical: z(6), justifyContent: 'center'},
    name: {color: tokens.fgSoft, fontSize: z(14)},
    text: {color: tokens.fgMuted, fontSize: z(12)},
    failed: {color: tokens.error},
    track: {height: 3, marginTop: z(4), borderRadius: 2, backgroundColor: tokens.outline},
    fill: {height: 3, borderRadius: 2, backgroundColor: tokens.accent},
  });
