/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useEffect, useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {executeCommand} from '../host/commands';
import {contributedViews, listExtensions, readManifestCommands, subscribeExtensions, type RowInfo} from '../host/extensions';
import type {FileEntryDTO} from '../host/files';
import {getMirrorStatus, subscribeMirror} from '../host/mirror';
import {getWorkspaceIdentity} from '../host/workspace';
import {useExtensionPrompts} from '../host/quickInput';
import {usePanels, type Waiting} from '../services/panels';
import {NO_CUSTOMIZATIONS, readCustomizations, type CustomFile, type Customizations} from './agentCustomizations';
import {AttentionCard, hasRequests} from './ExtensionDetail';
import {ExtensionIcon, ExtensionViewGroups, useExtensionInfos, type ViewGroup, type ViewRow} from './WebviewViewsPane';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';

const AGENT_CATEGORIES = ['ai', 'chat'];

const isAgent = (info?: RowInfo) => !!info?.categories.some(c => AGENT_CATEGORIES.includes(c.toLowerCase()));

const NEW_SESSION_TITLE = /\bnew\b.*\b(chat|session|conversation|thread|task)\b/i;

/** The requests of the agent extensions `ids` that wait for the user. */
export const agentWaiting = (waiting: Waiting[], ids: string[]) =>
  waiting.filter(w => ids.some(id => hasRequests(id, [w])));

/** Ids of the installed extensions that contribute views and are categorised AI or Chat. */
export function useAgentExtensionIds(): string[] {
  const [, bump] = useState(0);
  useEffect(() => subscribeExtensions(() => bump(n => n + 1)), []);
  const ids = [...new Set(contributedViews().map(v => v.extensionId))];
  const infos = useExtensionInfos(ids);
  return ids.filter(id => isAgent(infos[id]));
}

/** Runs the extension's "New ... chat/session" command when its manifest has one, then opens its first view. */
async function startSession(g: ViewGroup, onOpen: (view: ViewRow) => void) {
  const ext = listExtensions().find(e => e.id === g.extensionId);
  const command = ext && (await readManifestCommands(ext)).find(c => NEW_SESSION_TITLE.test(c.title));
  // The view opens first, so a command that never settles cannot keep it closed.
  onOpen(g.views[0]);
  if (command) {
    executeCommand(command.command).catch(() => {});
  }
}

type Props = {
  onOpen: (view: ViewRow) => void;
  onShowExtensions: () => void;
  /** Agent views open as editor tabs, and the active tab's view type. */
  openViews: ViewRow[];
  activeViewId: string | null;
  onSelectView: (viewType: string) => void;
  onOpenFile: (entry: FileEntryDTO) => void;
};

/** The Agent drawer: new-session chips, requests, open sessions, one card per AI or Chat extension, customizations. */
export function AgentPane({onOpen, onShowExtensions, openViews, activeViewId, onSelectView, onOpenFile}: Props) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  const waiting = usePanels(s => s.waiting);
  const progress = useExtensionPrompts(s => s.progress);
  const status = (g: ViewGroup) => {
    const names = [g.name, g.extensionId].map(n => n.toLowerCase());
    return hasRequests(g.extensionId, waiting)
      ? 'Needs input'
      : Object.values(progress).some(p => p.extensionName && names.includes(p.extensionName.toLowerCase()))
        ? 'Working'
        : 'Open';
  };
  return (
    <ExtensionViewGroups
      onShowExtensions={onShowExtensions}
      emptyText="No agent extensions installed"
      accept={isAgent}
      footer={<CustomizationsSection onOpenFile={onOpenFile} />}
      renderHeader={groups => {
        const sessions = openViews.flatMap(v => {
          const g = groups.find(x => x.extensionId === v.extensionId);
          return g ? [{view: v, group: g}] : [];
        });
        return (
          <>
            <Text style={styles.section}>New session</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {groups.map(g => (
                <Pressable
                  key={g.extensionId}
                  testID={`new-session-${g.extensionId}`}
                  accessibilityRole="button"
                  accessibilityLabel={`New ${g.name} session`}
                  style={styles.chip}
                  onPress={() => void startSession(g, onOpen)}>
                  <ExtensionIcon uri={g.info?.icon} size={z(20)} />
                  <Text numberOfLines={1} style={styles.text}>
                    {g.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <AttentionCard
              extensionIds={groups.map(g => g.extensionId)}
              title="Needs input"
              testID="agent-needs-input"
            />
            {sessions.length ? (
              <View testID="agent-sessions">
                <Text style={styles.section}>Sessions</Text>
                {sessions.map(({view, group}) => (
                  <Pressable
                    key={view.viewType}
                    testID={`agent-session-${view.viewType}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Session ${view.title}`}
                    accessibilityState={{selected: view.viewType === activeViewId}}
                    style={styles.sessionRow}
                    onPress={() => onSelectView(view.viewType)}>
                    <ExtensionIcon uri={group.info?.icon} size={z(20)} />
                    <Text numberOfLines={1} style={[styles.text, styles.grow]}>
                      {view.title}
                    </Text>
                    <Text style={styles.muted}>{status(group)}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <Text style={styles.section}>Agents</Text>
          </>
        );
      }}
      renderGroup={g => (
        <View testID={`agent-card-${g.extensionId}`} style={styles.card}>
          <View style={styles.head}>
            <ExtensionIcon uri={g.info?.icon} size={z(32)} />
            <View style={styles.grow}>
              <Text numberOfLines={1} style={styles.name}>
                {g.name}
              </Text>
              <Text numberOfLines={1} style={styles.muted}>
                {g.extensionId.split('.')[0]}
              </Text>
            </View>
          </View>
          {g.views.map(v => (
            <Pressable
              key={v.viewType}
              testID={`${v.tree ? 'tree' : 'webview'}-provider-${v.viewType}`}
              accessibilityRole="button"
              accessibilityLabel={`Open view ${v.title}`}
              style={styles.button}
              onPress={() => onOpen(v)}>
              <Text style={styles.text}>{v.title}</Text>
            </Pressable>
          ))}
        </View>
      )}
    />
  );
}

const CUSTOM_KINDS = [
  {key: 'instructions', title: 'Instructions'},
  {key: 'skills', title: 'Skills'},
  {key: 'mcpFiles', title: 'MCP Servers'},
] as const;

/** Workspace instruction files, skills and MCP servers; a row opens its file list, a file opens in the editor. */
function CustomizationsSection({onOpenFile}: {onOpenFile: (entry: FileEntryDTO) => void}) {
  const styles = useStyles(makeStyles);
  const [data, setData] = useState<Customizations>(NO_CUSTOMIZATIONS);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      void readCustomizations().then(
        next => live && setData(next),
        () => {},
      );
    load();
    // A finished sync can add or drop files, like the Explorer's reload.
    let wasSyncing = false;
    const off = subscribeMirror(() => {
      const syncing = !!getWorkspaceIdentity() && getMirrorStatus().syncing === true;
      if (wasSyncing && !syncing) {
        load();
      }
      wasSyncing = syncing;
    });
    return () => {
      live = false;
      off();
    };
  }, []);

  const count = (key: (typeof CUSTOM_KINDS)[number]['key']) => (key === 'mcpFiles' ? data.mcpServers : data[key].length);
  if (CUSTOM_KINDS.every(k => count(k.key) === 0)) {
    return null;
  }
  return (
    <View testID="agent-customizations">
      <Text style={styles.section}>Customizations</Text>
      {CUSTOM_KINDS.map(({key, title}) => {
        const files: CustomFile[] = data[key];
        const open = expanded === key && files.length > 0;
        return (
          <React.Fragment key={key}>
            <Pressable
              testID={`customization-${key}`}
              accessibilityRole="button"
              accessibilityLabel={`${title}, ${count(key)}`}
              accessibilityState={{expanded: open}}
              style={styles.sessionRow}
              onPress={() => setExpanded(open ? null : key)}>
              <Text style={[styles.text, styles.grow]}>{title}</Text>
              <Text style={styles.muted}>{count(key)}</Text>
            </Pressable>
            {open
              ? files.map(f => (
                  <Pressable
                    key={f.uri}
                    testID={`customization-file-${f.label}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${f.label}`}
                    style={[styles.sessionRow, styles.fileRow]}
                    onPress={() => onOpenFile(f)}>
                    <Text numberOfLines={1} style={styles.muted}>
                      {f.label}
                    </Text>
                  </Pressable>
                ))
              : null}
          </React.Fragment>
        );
      })}
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    card: {
      margin: z(12),
      marginBottom: 0,
      padding: z(12),
      gap: z(8),
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
    section: {color: tokens.fgMuted, fontSize: z(12), fontWeight: '600', marginHorizontal: z(12), marginTop: z(12)},
    chips: {gap: z(8), paddingHorizontal: z(12), paddingVertical: z(8)},
    chip: {
      minHeight: tap,
      flexDirection: 'row',
      alignItems: 'center',
      gap: z(8),
      paddingHorizontal: z(12),
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
    sessionRow: {minHeight: tap, flexDirection: 'row', alignItems: 'center', gap: z(12), paddingHorizontal: z(12)},
    fileRow: {paddingLeft: z(44)},
    head: {flexDirection: 'row', alignItems: 'center', gap: z(12)},
    grow: {flex: 1},
    name: {color: tokens.fgDim, fontSize: z(14), fontWeight: '600'},
    muted: {color: tokens.fgMuted, fontSize: z(13)},
    text: {color: tokens.fgDim, fontSize: z(13)},
    button: {
      minHeight: tap,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: tokens.outline,
      borderRadius: 4,
    },
  });
