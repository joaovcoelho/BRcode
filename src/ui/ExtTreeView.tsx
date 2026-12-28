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
import {IndentGuides, treePad, useGuidesVisible} from './TreeGuides';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A lazily loaded, expandable list of an extension's tree view. */
export function ExtTreeView({viewId, fallbackTitle, onBack}: {viewId: string; fallbackTitle: string; onBack: () => void}) {
  const {z} = useChrome();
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
  const guides = useGuidesVisible();
  const [current, setCurrent] = useState<{handle: string; parent: string | null} | null>(null);
  const active = current && (open[current.handle] && kids[current.handle]?.length ? current.handle : current.parent);
  // `path`: the handles of the row's ancestors, outermost first.
  const level = (handle: string, path: string[]): React.ReactNode =>
    (kids[handle] ?? []).map(item => (
      <View key={item.handle}>
        <Pressable
          testID={`tree-row-${item.handle}`}
          accessibilityLabel={item.label}
          accessibilityState={{selected: item.handle === current?.handle, ...(item.collapsible ? {expanded: !!open[item.handle]} : {})}}
          style={[styles.row, {paddingLeft: treePad(path.length, z)}, item.handle === current?.handle && styles.current]}
          onPress={() => {
            setCurrent({handle: item.handle, parent: path.at(-1) ?? null});
            if (item.collapsible) {
              toggle(item);
            }
            if (item.hasCommand) {
              clickTreeItem(viewId, item.handle).catch((e: unknown) => setError(errorText(e)));
            }
          }}>
          {guides ? <IndentGuides path={path} active={active} /> : null}
          {item.collapsible ? <Icon name={open[item.handle] ? 'chevron-down' : 'chevron-right'} size={z(16)} /> : <View style={styles.gap} />}
          <Text style={styles.label} numberOfLines={1}>
            {item.label}
          </Text>
          {item.description ? (
            <Text style={styles.muted} numberOfLines={1}>
              {item.description}
            </Text>
          ) : null}
        </Pressable>
        {item.collapsible && open[item.handle] ? level(item.handle, [...path, item.handle]) : null}
      </View>
    ));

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
      <ScrollView>{level('', [])}</ScrollView>
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    frame: {flex: 1, margin: z(8), borderWidth: 1, borderColor: tokens.outline, borderRadius: 6, overflow: 'hidden'},
    header: {flexDirection: 'row', alignItems: 'center', minHeight: tap, borderBottomWidth: 1, borderBottomColor: tokens.outline},
    back: {minWidth: tap, minHeight: tap, paddingHorizontal: z(12), justifyContent: 'center'},
    title: {flex: 1, paddingRight: z(12)},
    row: {flexDirection: 'row', alignItems: 'center', minHeight: tap, paddingRight: z(12), gap: z(6)},
    current: {backgroundColor: tokens.currentRow},
    gap: {width: z(16)},
    pad: {padding: z(12)},
    label: {color: tokens.fgDim, fontSize: z(13), flexShrink: 1},
    muted: {color: tokens.fgMuted, fontSize: z(13), flexShrink: 1},
  });
