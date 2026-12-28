/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useEffect, useRef, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {
  clickTreeItem,
  getTreeView,
  loadTreeChildren,
  setTreeVisible,
  subscribeTreeViews,
  type TreeItemDTO,
} from '../host/extTreeViews';
import {Icon} from './Icon';
import {LevelGuide} from './TreeGuides';
import {TreeRow, rowColor} from './TreeRow';
import {TREE} from './treeValues';
import {useTreeLines} from './useTreeLines';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A lazily loaded, expandable list of an extension's tree view. */
export function ExtTreeView({viewId, fallbackTitle, onBack}: {viewId: string; fallbackTitle: string; onBack: () => void}) {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const [view, setView] = useState(() => getTreeView(viewId));
  const [kids, setKids] = useState<Record<string, TreeItemDTO[]>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => subscribeTreeViews(() => setView(getTreeView(viewId))), [viewId]);

  // A refresh, or the host registering the tree again after a restart, reloads the roots and every open node.
  const generation = view ? view.refreshes : -1;
  useEffect(() => {
    const handles = ['', ...Object.keys(openRef.current).filter(h => openRef.current[h])];
    handles.forEach(h => {
      loadTreeChildren(viewId, h || undefined).then(
        rows => {
          setError(null);
          setKids(k => ({...k, [h]: rows}));
          if (!h) {
            // After the first load: a lazy extension creates its tree only when the roots are asked for.
            setTreeVisible(viewId, true);
          }
        },
        (e: unknown) => setError(errorText(e)),
      );
    });
  }, [viewId, generation]);

  // Hidden after Back, so the extension can pause work for it.
  useEffect(() => () => setTreeVisible(viewId, false), [viewId]);

  const toggle = (item: TreeItemDTO) => {
    const next = !open[item.handle];
    setOpen(o => ({...o, [item.handle]: next}));
    if (next && !kids[item.handle]) {
      loadTreeChildren(viewId, item.handle).then(
        rows => setKids(k => ({...k, [item.handle]: rows})),
        (e: unknown) => setError(errorText(e)),
      );
    }
  };

  // shortcut: no icons (themeIcon is sent but not drawn), checkboxes, drag and drop, inline actions or context menus; add with the Icon set and a menu sheet.
  const {lines, touch} = useTreeLines();
  const [current, setCurrent] = useState<{handle: string; parent: string} | null>(null);
  const active = current && (open[current.handle] && kids[current.handle]?.length ? current.handle : current.parent);
  const level = (parent: string, depth: number): React.ReactNode => {
    const items = kids[parent] ?? [];
    return (
      <View>
        {items.map(item => {
          const how = item.handle === current?.handle ? 'focused' : null;
          const color = rowColor(tokens, how);
          return (
            <View key={item.handle}>
              <TreeRow
                testID={`tree-row-${item.handle}`}
                depth={depth}
                current={how}
                accessibilityLabel={item.label}
                accessibilityState={{selected: !!how, ...(item.collapsible ? {expanded: !!open[item.handle]} : {})}}
                onPress={() => {
                  setCurrent({handle: item.handle, parent});
                  if (item.collapsible) {
                    toggle(item);
                  }
                  if (item.hasCommand) {
                    clickTreeItem(viewId, item.handle).catch((e: unknown) => setError(errorText(e)));
                  }
                }}>
                {item.collapsible ? <Icon name={open[item.handle] ? 'chevron-down' : 'chevron-right'} size={z(TREE.twistie)} color={how ? color : undefined} /> : <View style={styles.gap} />}
                <Text style={[styles.label, {color}]} numberOfLines={1}>
                  {item.label}
                </Text>
                {item.description ? (
                  <Text style={styles.muted} numberOfLines={1}>
                    {item.description}
                  </Text>
                ) : null}
              </TreeRow>
              {item.collapsible && open[item.handle] ? level(item.handle, depth + 1) : null}
            </View>
          );
        })}
        {depth > 0 && items.length ? <LevelGuide depth={depth} active={active === parent} lines={lines} /> : null}
      </View>
    );
  };

  const title = (view?.title ?? fallbackTitle) + (view?.badge ? ` (${view.badge})` : '');
  return (
    <View style={styles.frame}>
      <View style={styles.header}>
        <Pressable testID="tree-back" accessibilityLabel={`Close ${view?.title ?? fallbackTitle}`} style={styles.back} onPress={onBack}>
          <Text style={styles.label}>Back</Text>
        </Pressable>
        <Text testID="tree-title" style={[styles.label, styles.title]} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {view?.message ? (
        <Text testID="tree-message" style={[styles.muted, styles.pad]}>
          {view.message}
        </Text>
      ) : null}
      {error ? (
        <Text testID="tree-error" style={[styles.muted, styles.pad]}>
          {error}
        </Text>
      ) : null}
      <ScrollView {...touch}>{level('', 0)}</ScrollView>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    frame: {flex: 1, margin: z(8), borderWidth: 1, borderColor: tokens.outline, borderRadius: 6, overflow: 'hidden'},
    header: {flexDirection: 'row', alignItems: 'center', minHeight: tap, borderBottomWidth: 1, borderBottomColor: tokens.outline},
    back: {minWidth: tap, minHeight: tap, paddingHorizontal: z(12), justifyContent: 'center'},
    title: {flex: 1, paddingRight: z(12)},
    gap: {width: z(TREE.twistie)},
    pad: {padding: z(12)},
    label: {color: tokens.fgDim, fontSize: z(13), flexShrink: 1},
    muted: {color: tokens.fgMuted, fontSize: z(13), flexShrink: 1},
  });
