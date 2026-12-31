/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useEffect, useRef, useState} from 'react';
import {Image, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {disposeWebviewView, getExtWebview, resolveWebviewView, subscribeExtWebviews, reportViewVisible} from '../host/extWebviews';
import {subscribeTreeViews} from '../host/extTreeViews';
import {
  describeExtHostStatus,
  getExtHostStatus,
  isWorkspaceTrusted,
  onExtHostReady,
  onExtHostStatus,
  RESTART_EXT_HOST_COMMAND_ID,
  setWorkspaceTrust,
} from '../host/extHost';
import {evaluateWhen} from '../core/when';
import {executeCommand, getContext} from '../host/commands';
import {contributedViews, listExtensions, needsNative, readRowInfo, subscribeExtensions, type RowInfo} from '../host/extensions';
import {NativeTag} from './NativeTag';
import {getPublishedIdentity} from '../core/workspace';
import {ExtTreeView} from './ExtTreeView';
import {ExtHostWebView} from './ExtWebView';
import {Icon} from './Icon';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {box} from './shell/box';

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

export type ViewRow = {viewType: string; extensionId: string; title: string; tree?: boolean; location?: string; when?: string};

/** Only manifest-contributed views, like VS Code; a runtime-only provider has no place in the list. */
export function readRows(): ViewRow[] {
  return contributedViews().map(v => ({
    viewType: v.id,
    extensionId: v.extensionId,
    title: v.name,
    tree: v.type !== 'webview',
    location: v.location,
    ...(v.when ? {when: v.when} : {}),
  }));
}

/** The views VS Code would show now: those whose condition holds. Same names get their place added. */
export function visibleViews(views: ViewRow[]): ViewRow[] {
  const shown = views.filter(v => evaluateWhen(v.when, getContext));
  return shown.map(v => (shown.some(o => o !== v && o.title === v.title) ? {...v, title: [v.title, v.location].filter(Boolean).join(' - ')} : v));
}

export type ViewGroup = {extensionId: string; name: string; info?: RowInfo; views: ViewRow[]};

/** The extension's icon at `size`, or the extensions codicon when it has none or fails to load. */
export function ExtensionIcon({uri, size}: {uri?: string; size: number}) {
  const {tokens} = useChrome();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  return uri && !failed ? (
    <Image source={{uri}} style={{width: size, height: size}} onError={() => setFailed(true)} />
  ) : (
    <Icon name="extensions" size={size} color={tokens.fgMuted} />
  );
}

/** The body of a view tab: resolves the webview on mount and disposes it on unmount; a lost handle closes the tab. */
export function OpenViewContent({view, visible = true, onClose}: {view: ViewRow; visible?: boolean; onClose: () => void}) {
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

  useEffect(() => {
    if (handle) {
      reportViewVisible(handle, visible);
    }
  }, [handle, visible]);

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

// Read once per installed build: a pane mounted anew draws its rows at once, not after its manifests.
const infoCache = new Map<string, RowInfo>();
const cacheKey = (ext: {id: string; location: string}) => `${ext.id}@${ext.location}`;

/** Manifest info (icon, categories) of the installed extensions in `ids`, loaded as they appear. */
export function useExtensionInfos(ids: string[]): Record<string, RowInfo> {
  const [infos, setInfos] = useState<Record<string, RowInfo>>(() =>
    Object.fromEntries(
      listExtensions()
        .filter(e => ids.includes(e.id) && infoCache.has(cacheKey(e)))
        .map(e => [e.id, infoCache.get(cacheKey(e))!]),
    ),
  );
  const key = ids.join('|');
  useEffect(() => {
    let live = true;
    for (const ext of listExtensions().filter(e => key.split('|').includes(e.id))) {
      readRowInfo(ext).then(
        info => {
          infoCache.set(cacheKey(ext), info);
          if (live) {
            setInfos(prev => ({...prev, [ext.id]: info}));
          }
        },
        () => {},
      );
    }
    return () => {
      live = false;
    };
  }, [key]);
  return infos;
}

/**
 * Contributed views grouped by extension, with the restricted note and the starting, crashed and
 * empty states. `accept` hides extensions by their manifest info; `renderGroup` draws one extension.
 */
export function ExtensionViewGroups(props: {
  onShowExtensions: () => void;
  emptyText: string;
  /** A second line under the empty state's text. */
  emptyNote?: string;
  /** Label of the empty state's button to the Extensions activity. */
  emptyActionLabel?: string;
  accept?: (info: RowInfo | undefined) => boolean;
  renderGroup: (group: ViewGroup) => React.ReactNode;
  /** Above the groups, only when some are shown. `loading`: a manifest is unread, so `groups` may grow. */
  renderHeader?: (groups: ViewGroup[], loading: boolean, starting: boolean) => React.ReactNode;
  /** Below the groups, or below the empty state. */
  footer?: React.ReactNode;
}) {
  const {onShowExtensions, emptyText, emptyNote, emptyActionLabel = 'Open Extensions', accept, renderGroup, renderHeader, footer} = props;
  const styles = useStyles(makeStyles);
  const [rows, setRows] = useState(readRows);
  const [hostStatus, setHostStatus] = useState(getExtHostStatus);
  const [trusted, setTrusted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => {
      setRows(readRows());
      setHostStatus(getExtHostStatus());
    };
    const offExtensions = subscribeExtensions(refresh);
    const offTrees = subscribeTreeViews(refresh);
    const offReady = onExtHostReady(refresh);
    const offStatus = onExtHostStatus(setHostStatus);
    return () => {
      offExtensions();
      offTrees();
      offReady();
      offStatus();
    };
  }, []);

  const infos = useExtensionInfos([...new Set(rows.map(r => r.extensionId))]);

  const posixRoot = getPublishedIdentity()?.posixRoot;
  const restricted = !!posixRoot && !trusted && !isWorkspaceTrusted(posixRoot);

  const installed = listExtensions();
  const groups: ViewGroup[] = [];
  for (const row of rows) {
    let group = groups.find(g => g.extensionId === row.extensionId);
    if (!group) {
      const ext = installed.find(e => e.id === row.extensionId);
      group = {extensionId: row.extensionId, name: ext?.name || row.extensionId, info: infos[row.extensionId], views: []};
      groups.push(group);
    }
    group.views.push(row);
  }
  const shown = groups.filter(g => !accept || accept(g.info));
  const loading = !!accept && groups.some(g => !g.info && installed.some(e => e.id === g.extensionId));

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
  if (shown.length === 0) {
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
        ) : loading ? null : (
          <View testID="webview-empty">
            <Text style={[styles.text, styles.row]}>{emptyText}</Text>
            {emptyNote ? <Text style={[styles.text, styles.row]}>{emptyNote}</Text> : null}
            <Pressable
              testID="webview-open-extensions"
              accessibilityRole="button"
              accessibilityLabel={emptyActionLabel}
              style={[styles.trust, styles.emptyAction]}
              onPress={onShowExtensions}>
              <Text style={styles.text}>{emptyActionLabel}</Text>
            </Pressable>
          </View>
        )}
        {footer}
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
      {renderHeader?.(shown, loading, hostStatus.state === 'starting')}
      {shown.map(g => (
        <React.Fragment key={g.extensionId}>{renderGroup(g)}</React.Fragment>
      ))}
      {footer}
    </ScrollView>
  );
}

/** The Extension Views drawer: the views extensions contribute, one header per extension. Tapping one opens it as an editor tab. */
export function WebviewViewsPane({onOpen, onShowExtensions}: {onOpen: (view: ViewRow) => void; onShowExtensions: () => void}) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <ExtensionViewGroups
      onShowExtensions={onShowExtensions}
      emptyText="No extension adds a view yet. Extensions such as AI assistants or previews add their panels here."
      emptyActionLabel="Browse extensions"
      renderHeader={() => (
        <Text testID="extension-views-intro" style={[styles.text, styles.intro]}>
          Panels added by your extensions, such as chats, previews and tool windows. Tap one to open it.
        </Text>
      )}
      renderGroup={g => (
        <View testID={`extension-views-${g.extensionId}`} style={styles.card}>
          <View style={styles.header}>
            <ExtensionIcon uri={g.info?.icon} size={z(28)} />
            <View style={styles.headerText}>
              <Text numberOfLines={1} style={styles.headerName}>
                {g.name}
              </Text>
              <Text style={styles.sub}>{g.views.length === 1 ? '1 view' : `${g.views.length} views`}</Text>
              {needsNative(g.extensionId) ? <NativeTag /> : null}
            </View>
          </View>
          {g.views.map(v => (
            <Pressable
              key={v.viewType}
              testID={`${v.tree ? 'tree' : 'webview'}-provider-${v.viewType}`}
              accessibilityRole="button"
              accessibilityLabel={`Open view ${v.title}${v.location ? `, ${v.location}` : ''}`}
              style={styles.viewRow}
              onPress={() => onOpen(v)}>
              <Icon name={v.tree ? 'list-tree' : 'window'} size={z(18)} />
              <View style={styles.headerText}>
                <Text numberOfLines={1} style={styles.viewTitle}>
                  {v.title}
                </Text>
                {v.location ? (
                  <Text numberOfLines={1} style={styles.sub}>
                    {v.location}
                  </Text>
                ) : null}
              </View>
              <Icon name="chevron-right" size={z(18)} />
            </Pressable>
          ))}
        </View>
      )}
    />
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    action: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
    row: {minHeight: tap, paddingHorizontal: z(12), justifyContent: 'center'},
    text: {color: tokens.fgDim, fontSize: z(13)},
    intro: {color: tokens.fgMuted, marginHorizontal: z(12), marginVertical: z(8)},
    card: {marginHorizontal: z(12), marginVertical: z(6), borderRadius: 8, overflow: 'hidden', ...box(tokens)},
    header: {flexDirection: 'row', alignItems: 'center', gap: z(10), padding: z(12), backgroundColor: tokens.hover},
    headerText: {flex: 1},
    headerName: {color: tokens.fg, fontWeight: '600', fontSize: z(14)},
    sub: {color: tokens.fgMuted, fontSize: z(12)},
    viewRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: z(10),
      minHeight: tap,
      paddingHorizontal: z(12),
      paddingVertical: z(8),
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: tokens.outline,
    },
    viewTitle: {color: tokens.fgDim, fontSize: z(14)},
    note: {margin: z(12), padding: z(12), gap: z(8), ...box(tokens), borderRadius: 4},
    emptyAction: {marginHorizontal: z(12)},
    trust: {
      minHeight: tap,
      justifyContent: 'center',
      alignItems: 'center',
      ...box(tokens),
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
  });
