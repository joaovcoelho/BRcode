/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {Pressable, StyleSheet, Text, View} from 'react-native';
import {chromeTokens, type ChromeTokens} from '../host/themes';
import {Icon} from './Icon';
import {ACTIVITY_BAR_SIZE, ACTIVITY_ICON, ACTIVITY_IDS, ACTIVITY_LABEL, ICON_FONT_SIZE, type ActivityId} from './layout';

const MUTED = '#858585';

type Props = {
  landscape: boolean;
  active: ActivityId;
  sidebarOpen: boolean;
  panelOpen: boolean;
  /** Source-control change count; the badge hides at 0. */
  scmCount: number;
  onActivity: (id: ActivityId) => void;
  onTogglePanel: () => void;
  tokens?: ChromeTokens;
};

/** Portrait bottom bar / landscape rail: codicons, accent + 2 dp indicator on the open view. */
export function ActivityBar(props: Props) {
  const {landscape, active, sidebarOpen, panelOpen, scmCount, onActivity, onTogglePanel} = props;
  const tokens = props.tokens ?? chromeTokens();
  const indicator = landscape ? styles.indicatorLeft : styles.indicatorTop;
  return (
    <View testID="part-activity" style={[landscape ? styles.rail : styles.bar, {backgroundColor: tokens.activity}]}>
      {ACTIVITY_IDS.map(id => {
        const selected = sidebarOpen && active === id;
        return (
          <Pressable
            key={id}
            onPress={() => onActivity(id)}
            style={styles.item}
            accessibilityRole="tab"
            accessibilityLabel={scmCount > 0 && id === 'scm' ? `${ACTIVITY_LABEL[id]}, ${scmCount} changes` : ACTIVITY_LABEL[id]}
            accessibilityState={{selected}}
          >
            {selected ? <View style={[indicator, {backgroundColor: tokens.accent}]} /> : null}
            <Icon name={ACTIVITY_ICON[id]} size={ICON_FONT_SIZE} color={selected ? tokens.accent : MUTED} />
            {id === 'scm' && scmCount > 0 ? (
              <View testID="scm-badge" style={[styles.badge, {backgroundColor: tokens.accent}]}>
                <Text style={styles.badgeText}>{scmCount}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      <Pressable
        onPress={onTogglePanel}
        style={styles.item}
        accessibilityRole="button"
        accessibilityLabel="Panel"
        accessibilityState={{selected: panelOpen}}
      >
        <Icon name={panelOpen ? 'chevron-down' : 'chevron-up'} size={ICON_FONT_SIZE} color={panelOpen ? tokens.accent : MUTED} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: ACTIVITY_BAR_SIZE,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#111',
  },
  rail: {
    width: ACTIVITY_BAR_SIZE,
    alignItems: 'center',
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: '#111',
  },
  item: {width: ACTIVITY_BAR_SIZE, height: ACTIVITY_BAR_SIZE, alignItems: 'center', justifyContent: 'center'},
  indicatorTop: {position: 'absolute', top: 0, left: 8, right: 8, height: 2},
  indicatorLeft: {position: 'absolute', left: 0, top: 8, bottom: 8, width: 2},
  badge: {
    position: 'absolute',
    top: 6,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {color: '#fff', fontSize: 10, fontWeight: '700'},
});
