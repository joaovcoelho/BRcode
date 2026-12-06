/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {
  disposeWebviewView,
  getExtWebview,
  listWebviewViewProviders,
  resolveWebviewView,
  subscribeExtWebviews,
} from '../host/extWebviews';
import {listTreeViews, subscribeTreeViews} from '../host/extTreeViews';
import {isWorkspaceTrusted, RESTART_EXT_HOST_COMMAND_ID, setWorkspaceTrust} from '../host/extHost';
import {executeCommand} from '../host/commands';
import {contributedViews, listExtensions, subscribeExtensions} from '../host/extensions';
import {getPublishedIdentity} from '../core/workspace';
import {ExtTreeView} from './ExtTreeView';
import {ExtHostWebView} from './ExtWebView';
import {ExtensionName} from './ExtensionName';
import {Icon} from './Icon';

/** Sidebar title action, like VS Code's Running Extensions restart; disabled while a restart runs. */
export function RestartExtHostAction() {
  const [pending, setPending] = useState(false);
  const disabled = pending;
  return (
    <Pressable
      testID="restart-ext-host"
      accessibilityRole="button"
      accessibilityLabel="Restart Extension Host"
      accessibilityState={{disabled}}
      disabled={disabled}
      style={styles.action}
      onPress={() => {
        setPending(true);
        void executeCommand(RESTART_EXT_HOST_COMMAND_ID).finally(() => setPending(false));
      }}>
      <Icon name="refresh" size={20} color={disabled ? '#8b949e' : undefined} />
    </Pressable>
  );
}

type Row = {viewType: string; extensionId: string; title: string; tree?: boolean};

/** Manifest views first (they carry the title), then runtime providers not already listed. */
function readRows(): Row[] {
  const rows = new Map<string, Row>();
  for (const v of contributedViews()) {
    rows.set(v.id, {viewType: v.id, extensionId: v.extensionId, title: v.name, tree: v.type !== 'webview'});
  }
  for (const p of listWebviewViewProviders()) {
    if (!rows.has(p.viewType)) {
      rows.set(p.viewType, {viewType: p.viewType, extensionId: p.extensionId, title: p.viewType});
    }
  }
  for (const id of listTreeViews()) {
    if (!rows.has(id)) {
      rows.set(id, {viewType: id, extensionId: '', title: id, tree: true});
    }
  }
  return [...rows.values()];
}

function ownerName(row: Row | null): string {
  return listExtensions().find(e => e.id === row?.extensionId)?.name ?? row?.extensionId ?? '';
}

export function WebviewViewsPane() {
  const [providers, setProviders] = useState(readRows);
  const [handle, setHandle] = useState<string | null>(null);
  const [opened, setOpened] = useState<Row | null>(null);
  const [openedTree, setOpenedTree] = useState<Row | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trusted, setTrusted] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setProviders(readRows());
      // A restarted host drops every webview: leave a view whose handle is gone.
      setHandle(h => (h && getExtWebview(h) ? h : null));
    };
    const offWebviews = subscribeExtWebviews(refresh);
    const offExtensions = subscribeExtensions(refresh);
    const offTrees = subscribeTreeViews(refresh);
    return () => {
      offWebviews();
      offExtensions();
      offTrees();
    };
  }, []);

  const posixRoot = getPublishedIdentity()?.posixRoot;
  const restricted = !!posixRoot && !trusted && !isWorkspaceTrusted(posixRoot);

  useEffect(() => (handle ? () => disposeWebviewView(handle) : undefined), [handle]);

  if (openedTree) {
    return <ExtTreeView viewId={openedTree.viewType} fallbackTitle={openedTree.title} onBack={() => setOpenedTree(null)} />;
  }
  if (handle) {
    return (
      <View style={styles.frame}>
        <View style={styles.header}>
          <Pressable
            testID="webview-back"
            accessibilityRole="button"
            accessibilityLabel="Back to extension views"
            style={styles.back}
            onPress={() => setHandle(null)}>
            <Text style={styles.text}>Back</Text>
          </Pressable>
          <View testID="webview-owner" style={styles.owner}>
            <ExtensionName>{ownerName(opened)}</ExtensionName>
            <Text numberOfLines={1} style={styles.muted}>
              {opened?.title}
            </Text>
          </View>
        </View>
        <View style={styles.fill}>
          <ExtHostWebView handle={handle} />
        </View>
      </View>
    );
  }
  const note = restricted ? (
    <View testID="webview-restricted" style={styles.note}>
      <Text style={styles.text}>
        This folder is in restricted mode, so extensions that run code do not start. Trust it only if you trust its
        contents.
      </Text>
      <Pressable
        testID="webview-trust"
        accessibilityRole="button"
        accessibilityLabel="Trust this folder"
        style={styles.trust}
        onPress={() => {
          setWorkspaceTrust(true).then(
            () => setTrusted(true),
            (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
          );
        }}>
        <Text style={styles.text}>Trust this folder</Text>
      </Pressable>
    </View>
  ) : null;
  if (providers.length === 0) {
    return (
      <View>
        {note}
        <Text testID="webview-empty" style={[styles.text, styles.row]}>
          No extension views. Install an extension that contributes a view.
        </Text>
      </View>
    );
  }
  return (
    <ScrollView>
      {note}
      {error ? (
        <Text testID="webview-error" style={[styles.text, styles.row]}>
          {error}
        </Text>
      ) : null}
      {providers.map(p => (
        <Pressable
          key={p.viewType}
          testID={`${p.tree ? 'tree' : 'webview'}-provider-${p.viewType}`}
          accessibilityRole="button"
          accessibilityLabel={`Open view ${p.title}`}
          style={styles.row}
          onPress={() => {
            setError(null);
            if (p.tree) {
              setOpenedTree(p);
              return;
            }
            resolveWebviewView(p.viewType).then(h => {
              setOpened(p);
              setHandle(h);
            }, (e: unknown) =>
              setError(e instanceof Error ? e.message : String(e)),
            );
          }}>
          <Text style={styles.text}>{p.title}</Text>
          <Text style={styles.muted}>{p.extensionId ? `${p.extensionId} · ${p.viewType}` : p.viewType}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: {flex: 1},
  frame: {flex: 1, margin: 8, borderWidth: 1, borderColor: '#3c3c3c', borderRadius: 6, overflow: 'hidden'},
  header: {flexDirection: 'row', alignItems: 'center', minHeight: 44, borderBottomWidth: 1, borderBottomColor: '#3c3c3c'},
  back: {minWidth: 44, minHeight: 44, paddingHorizontal: 12, justifyContent: 'center'},
  owner: {flex: 1, justifyContent: 'center', paddingRight: 12},
  action: {minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center'},
  row: {minHeight: 44, paddingHorizontal: 12, justifyContent: 'center'},
  text: {color: '#cccccc', fontSize: 13},
  muted: {color: '#8b949e', fontSize: 13},
  note: {margin: 12, padding: 12, gap: 8, borderWidth: 1, borderColor: '#3c3c3c', borderRadius: 4},
  trust: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#3c3c3c',
    borderRadius: 4,
    backgroundColor: '#2d2d2d',
  },
});
