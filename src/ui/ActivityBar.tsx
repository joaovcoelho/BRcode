/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {chromeTokens, type ChromeTokens} from '../host/themes';
import {Icon} from './Icon';
import {ACTIVITY_BAR_SIZE, ACTIVITY_ICON, ACTIVITY_IDS, ACTIVITY_LABEL, ICON_FONT_SIZE, type ActivityId} from './layout';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import type {PageButton, PagePress} from './shell/usePagePreview';

type Props = {
  landscape: boolean;
  active: ActivityId;
  sidebarOpen: boolean;
  panelOpen: boolean;
  /** Source-control change count; the badge hides at 0. */
  scmCount: number;
  /** Agent requests waiting for the user; the badge hides at 0. */
  agentCount?: number;
  press: (button: PageButton) => PagePress;
  tokens?: ChromeTokens;
};

/** Portrait bottom bar / landscape rail: codicons, accent + 2 dp indicator on the open view. */
export function ActivityBar(props: Props) {
  const {landscape, active, sidebarOpen, panelOpen, scmCount, agentCount = 0, press} = props;
  const tokens = props.tokens ?? chromeTokens();
  const {zb} = useChrome();
  const styles = useStyles(makeStyles);
  const icon = zb(ICON_FONT_SIZE);
  const indicator = landscape ? styles.indicatorLeft : styles.indicatorTop;
  return (
    <View testID="part-activity" style={[landscape ? styles.rail : styles.bar, {backgroundColor: tokens.activity}]}>
      {ACTIVITY_IDS.map(id => {
        const selected = sidebarOpen && active === id;
        const badge = id === 'scm' ? scmCount : id === 'agent' ? agentCount : 0;
        const badgeLabel = id === 'scm' ? `${ACTIVITY_LABEL[id]}, ${badge} changes` : `${ACTIVITY_LABEL[id]}, ${badge} waiting`;
        return (
          <Pressable
            key={id}
            {...press(id)}
            style={styles.item}
            accessibilityRole="tab"
            accessibilityLabel={badge > 0 ? badgeLabel : ACTIVITY_LABEL[id]}
            accessibilityState={{selected}}
          >
            {selected ? <View style={[indicator, {backgroundColor: tokens.activityLine}]} /> : null}
            <Icon name={ACTIVITY_ICON[id]} size={icon} color={selected ? tokens.activityFg : tokens.activityMuted} />
            {badge > 0 ? (
              <View testID={`${id}-badge`} style={[styles.badge, {backgroundColor: tokens.badgeBg}]}>
                <Text style={styles.badgeText}>{badge}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
      <Pressable
        {...press('panel')}
        style={styles.item}
        accessibilityRole="button"
        accessibilityLabel="Panel"
        accessibilityState={{selected: panelOpen}}
      >
        <Icon name={panelOpen ? 'layout-panel' : 'layout-panel-off'} size={icon} color={panelOpen ? tokens.activityFg : tokens.activityMuted} />
      </Pressable>
    </View>
  );
}

// The bar keeps ACTIVITY_BAR_SIZE: EditorShell's panel clamp counts it. Zoom grows the glyphs and the badge count only.
const makeStyles = ({tokens, zb}: Chrome) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-around',
      height: ACTIVITY_BAR_SIZE,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.border,
    },
    rail: {
      width: ACTIVITY_BAR_SIZE,
      alignItems: 'center',
      borderRightWidth: StyleSheet.hairlineWidth,
      borderRightColor: tokens.border,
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
    badgeText: {color: tokens.badgeFg, fontSize: zb(10), fontWeight: '700'},
  });
