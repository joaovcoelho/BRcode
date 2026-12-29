/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useRef } from 'react';
import {
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type HostInstance,
} from 'react-native';
import {Pressable} from '../Pressable';
import { useThemeTokens } from './useChrome';
import { useTouched } from './useTouched';
import type { ChromeTokens } from '../../host/themes';
import { FileIcon } from '../FileIcon';
import { Icon } from '../Icon';
import { usePreviewButton } from '../MarkdownPreview';
import {
  SPLIT_GAP,
  clampSplitFirst,
  splitFirstWidth,
  splitFractionFor,
  stepWidth,
} from '../overlays/drawerGestures';
import type { GroupId, Tab } from '../useEditorTabs';
import { middleEllipsis } from './tabLabels';
import { useTabInSight } from './useTabInSight';

export const TAB_STRIP_HEIGHT = 44;
export const CLOSE_GROUP_WIDTH = 44;

/** What the editor area needs to draw two groups; absent outside code mode. */
export type SplitUi = {
  split: boolean;
  /** Tabs of group 1 (group 0 stays the `tabs` of the area). */
  tabs1: Tab[];
  active: [string | null, string | null];
  fraction: number;
  focused: GroupId;
  onSplitTab: (uri: string) => void;
  onCloseGroup: (group: GroupId) => void;
  onFraction: (fraction: number) => void;
};

/** Where the groups sit in an area `total` dp wide: strip widths follow the page's two editors and its gap. */
export function splitGeometry(fraction: number, total: number) {
  const first = splitFirstWidth(fraction, total);
  return { first, secondLeft: first + SPLIT_GAP, secondWidth: Math.max(0, total - first - SPLIT_GAP) };
}

/** The focused group's strip is underlined and reported as selected; an unfocused one keeps its space. */
export function stripFocus(tokens: ChromeTokens, focused: boolean) {
  return {
    style: { borderBottomWidth: 2, borderBottomColor: focused ? tokens.accent : 'transparent' },
    accessibilityState: { selected: focused },
  };
}

export function CloseGroupButton({ group, onPress }: { group: GroupId; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Close group ${group + 1}`}
      style={styles.closeGroup}
    >
      <Icon name="close-all" size={16} />
    </Pressable>
  );
}

type HandleProps = {
  first: number;
  total: number;
  onFraction: (fraction: number) => void;
};

/** The drag handle between the groups. It sits in the page's empty gap, so its full 44 dp covers no tab or text. */
export function SplitHandle({ first, total, onFraction }: HandleProps) {
  const { grip, accent } = useThemeTokens();
  const { touched, touch } = useTouched();
  const live = useRef({ first, total });
  live.current = { first, total };
  const start = useRef(0);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = live.current.first;
      },
      onPanResponderMove: (_e, g) => onFraction(splitFractionFor(start.current + g.dx, live.current.total)),
    }),
  ).current;
  const onAction = ({ nativeEvent: { actionName } }: { nativeEvent: { actionName: string } }) => {
    if (actionName === 'increment' || actionName === 'decrement') {
      const next = stepWidth(first, total, actionName === 'increment' ? 1 : -1, clampSplitFirst);
      onFraction(splitFractionFor(next, total));
    }
  };
  return (
    <View
      testID="split-resize"
      accessibilityLabel="Resize editor groups"
      accessibilityRole="adjustable"
      accessibilityValue={{
        min: clampSplitFirst(0, total),
        max: clampSplitFirst(Number.MAX_SAFE_INTEGER, total),
        now: first,
      }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onAction}
      style={[styles.handle, { left: first, width: SPLIT_GAP }]}
      {...touch}
      {...responder.panHandlers}
    >
      <View style={[styles.handleLine, { backgroundColor: touched ? accent : grip }]} />
    </View>
  );
}

type StripProps = {
  tokens: ChromeTokens;
  left: number;
  width: number;
  tabs: Tab[];
  labels: Record<string, string>;
  activeUri: string | null;
  opened?: number;
  focused: boolean;
  pinned: Record<string, true>;
  isDirty: (uri: string) => boolean;
  isPreviewed: (uri: string) => boolean;
  onOpen: (tab: Tab) => void;
  onClose: (tab: Tab, dirty: boolean) => void;
  onMenu: (tab: Tab, node: HostInstance | null) => void;
  onCloseGroup: () => void;
  /** The Preview button's state; null when the shown tab has none. */
  preview: { on: boolean | null; onPress: () => void };
};

/** Group 1's tab strip: file tabs only, with the same open, close and long-press menu as group 0's. */
export function SecondStrip({
  tokens,
  left,
  width,
  tabs,
  labels,
  activeUri,
  opened,
  focused,
  pinned,
  isDirty,
  isPreviewed,
  onOpen,
  onClose,
  onMenu,
  onCloseGroup,
  preview,
}: StripProps) {
  const refs = useRef<Record<string, HostInstance | null>>({});
  const { inset, button } = usePreviewButton(preview.on, preview.onPress);
  const strip = useTabInSight(activeUri, opened, inset, (uri) => refs.current[uri]);
  const focus = stripFocus(tokens, focused);
  return (
    <View
      testID="tab-strip-1"
      accessibilityState={focus.accessibilityState}
      style={[styles.strip, { left, width, backgroundColor: tokens.tabBar }, focus.style]}
    >
      <View style={styles.stripScroll}>
        <ScrollView horizontal ref={strip} contentContainerStyle={[styles.stripRow, { paddingRight: 4 + inset }]}>
          {tabs.map((tab) => {
            const dirty = isDirty(tab.uri);
            return (
              <View
                key={tab.uri}
                ref={(node) => {
                  refs.current[tab.uri] = node;
                }}
                style={[
                  styles.tab,
                  { backgroundColor: tokens.tabInactive, borderColor: tokens.tabBorder },
                  tab.uri === activeUri && { backgroundColor: tokens.tabActive, borderColor: tokens.accent },
                ]}
              >
                <Pressable
                  onPress={() => onOpen(tab)}
                  onLongPress={() => onMenu(tab, refs.current[tab.uri] ?? null)}
                  accessibilityLabel={`${tab.name}${isPreviewed(tab.uri) ? ', preview' : ''}${dirty ? ', unsaved' : ''}`}
                  accessibilityActions={[{ name: 'tabMenu', label: 'Tab menu' }]}
                  onAccessibilityAction={() => onMenu(tab, refs.current[tab.uri] ?? null)}
                  style={styles.tabHit}
                >
                  <FileIcon bar name={tab.name} />
                  <Text style={[styles.tabLabel, { color: tokens.tabFg }, pinned[tab.uri] && styles.tabPinned]} numberOfLines={1}>
                    {labels[tab.uri] ?? middleEllipsis(tab.name)}
                    {dirty ? ' •' : ''}
                  </Text>
                </Pressable>
                <Pressable onPress={() => onClose(tab, dirty)} accessibilityLabel={`Close ${tab.name}`} style={styles.tabClose}>
                  <Icon name="close" size={16} />
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
        {button}
      </View>
      <CloseGroupButton group={1} onPress={onCloseGroup} />
    </View>
  );
}

const styles = StyleSheet.create({
  handle: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center' },
  handleLine: { width: 2, flex: 1 },
  strip: {
    position: 'absolute',
    top: 0,
    height: TAB_STRIP_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  stripScroll: { flex: 1, alignSelf: 'stretch', overflow: 'hidden' },
  stripRow: { alignItems: 'center', paddingHorizontal: 4 },
  closeGroup: { width: CLOSE_GROUP_WIDTH, minHeight: TAB_STRIP_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingLeft: 10,
    marginRight: 4,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
  },
  tabHit: { maxWidth: 162, minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6 },
  tabLabel: { fontSize: 13, flexShrink: 1 },
  tabPinned: { fontWeight: '700' },
  tabClose: { minWidth: 32, minHeight: 36, alignItems: 'center', justifyContent: 'center' },
});
