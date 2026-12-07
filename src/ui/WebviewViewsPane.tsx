/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {
  disposeWebviewView,
  getExtWebview,
  listWebviewViewProviders,
  resolveWebviewView,
  subscribeExtWebviews,
} from '../host/extWebviews';
import {listTreeViews, subscribeTreeViews} from '../host/extTreeViews';
import {
  describeExtHostStatus,
  getExtHostStatus,
  isWorkspaceTrusted,
  onExtHostReady,
  onExtHostStatus,
  RESTART_EXT_HOST_COMMAND_ID,
  setWorkspaceTrust,
} from '../host/extHost';
import {executeCommand} from '../host/commands';
import {contributedViews, subscribeExtensions} from '../host/extensions';
import {getPublishedIdentity} from '../core/workspace';
import {ExtTreeView} from './ExtTreeView';
import {ExtHostWebView} from './ExtWebView';
import {Icon} from './Icon';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

/** Sidebar title action, like VS Code's Running Extensions restart; disabled while a restart runs. */
export function RestartExtHostAction() {
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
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
      <Icon name="refresh" size={z(20)} color={disabled ? tokens.fgMuted : undefined} />
    </Pressable>
  );
}

export type ViewRow = {viewType: string; extensionId: string; title: string; tree?: boolean};

/** Manifest views first (they carry the title), then runtime providers not already listed. */
function readRows(): ViewRow[] {
  const rows = new Map<string, ViewRow>();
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

/** The body of a view tab: resolves the webview on mount and disposes it on unmount; a lost handle closes the tab. */
export function OpenViewContent({view, onClose}: {view: ViewRow; onClose: () => void}) {
  const styles = useStyles(makeStyles);
  const [handle, setHandle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handleRef = useRef<string | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (view.tree) {
      return undefined;
    }
    let mounted = true;
    resolveWebviewView(view.viewType).then(
      h => {
        if (!mounted) {
          disposeWebviewView(h);
          return;
        }
        handleRef.current = h;
        setHandle(h);
      },
      (e: unknown) => mounted && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      mounted = false;
      if (handleRef.current) {
        disposeWebviewView(handleRef.current);
        handleRef.current = null;
      }
    };
  }, [view.viewType, view.tree]);

  // A restarted host drops every webview: close the tab whose handle is gone.
  useEffect(
    () =>
      subscribeExtWebviews(() => {
        if (handleRef.current && !getExtWebview(handleRef.current)) {
          handleRef.current = null;
          closeRef.current();
        }
      }),
    [],
  );

  if (view.tree) {
    return <ExtTreeView viewId={view.viewType} fallbackTitle={view.title} onBack={onClose} />;
  }
  if (error) {
    return (
      <Text testID="webview-error" style={[styles.text, styles.row]}>
        {error}
      </Text>
    );
  }
  return handle ? <ExtHostWebView handle={handle} /> : null;
}

/** The Agent drawer: every view an extension offers. Tapping one opens it as an editor tab. */
export function WebviewViewsPane({onOpen, onShowExtensions}: {onOpen: (view: ViewRow) => void; onShowExtensions: () => void}) {
  const styles = useStyles(makeStyles);
  const [providers, setProviders] = useState(readRows);
  const [hostStatus, setHostStatus] = useState(getExtHostStatus);
  const [trusted, setTrusted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      setProviders(readRows());
      setHostStatus(getExtHostStatus());
    };
    const offWebviews = subscribeExtWebviews(refresh);
    const offExtensions = subscribeExtensions(refresh);
    const offTrees = subscribeTreeViews(refresh);
    const offReady = onExtHostReady(refresh);
    const offStatus = onExtHostStatus(setHostStatus);
    return () => {
      offWebviews();
      offExtensions();
      offTrees();
      offReady();
      offStatus();
    };
  }, []);

  const posixRoot = getPublishedIdentity()?.posixRoot;
  const restricted = !!posixRoot && !trusted && !isWorkspaceTrusted(posixRoot);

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
        {hostStatus.state === 'starting' ? (
          <Text testID="webview-starting" style={[styles.text, styles.row]}>
            Starting extensions...
          </Text>
        ) : hostStatus.state === 'crashed' ? (
          <Text testID="webview-crashed" style={[styles.text, styles.row]}>
            {describeExtHostStatus(hostStatus)}
          </Text>
        ) : (
          <View testID="webview-empty">
            <Text style={[styles.text, styles.row]}>No agent extensions installed</Text>
            <Pressable
              testID="webview-open-extensions"
              accessibilityRole="button"
              accessibilityLabel="Open Extensions"
              style={[styles.trust, styles.emptyAction]}
              onPress={onShowExtensions}>
              <Text style={styles.text}>Open Extensions</Text>
            </Pressable>
          </View>
        )}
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
          onPress={() => onOpen(p)}>
          <Text style={styles.text}>{p.title}</Text>
          <Text style={styles.muted}>{p.extensionId ? `${p.extensionId} · ${p.viewType}` : p.viewType}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    action: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
    row: {minHeight: tap, paddingHorizontal: z(12), justifyContent: 'center'},
    text: {color: tokens.fgDim, fontSize: z(13)},
    muted: {color: tokens.fgMuted, fontSize: z(13)},
    note: {margin: z(12), padding: z(12), gap: z(8), borderWidth: 1, borderColor: tokens.outline, borderRadius: 4},
    emptyAction: {marginHorizontal: z(12)},
    trust: {
      minHeight: tap,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
  });
