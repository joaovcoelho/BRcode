/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet, Text, View, type HostInstance} from 'react-native';
import {Pressable} from './Pressable';
import {subscribeContext} from '../host/commands';
import {contributedViews, listExtensions, needsNative, subscribeExtensions, type RowInfo} from '../host/extensions';
import {capabilities} from '../host/app';
import {listOpenViewWebviews, type ExtWebviewDTO} from '../host/extWebviews';
import type {FileEntryDTO} from '../host/files';
import {getMirrorStatus, subscribeMirror} from '../host/mirror';
import {getWorkspaceIdentity} from '../host/workspace';
import {useExtensionPrompts} from '../host/quickInput';
import {usePanels, type Waiting} from '../services/panels';
import {NO_CUSTOMIZATIONS, readCustomizations, type CustomFile, type Customizations} from './agentCustomizations';
import {agentSessions, bySignal, closeSession, newSessionOf, type AgentSession} from './agentSessions';
import {useStartSession} from './useStartSession';
import {shortAgentName, stateWord} from '../host/agentActivity';
import {useAgentStates} from './agentStates';
import {AttentionCard, hasRequests} from './ExtensionDetail';
import {Icon} from './Icon';
import {NATIVE_TAG, NativeTag} from './NativeTag';
import {CardModal} from './overlays/CardModal';
import {ActionTray, useActionTray} from './shell/DropTray';
import {ExtensionIcon, ExtensionViewGroups, readRows, useExtensionInfos, visibleViews, type ViewGroup, type ViewRow} from './WebviewViewsPane';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {box} from './shell/box';

const AGENT_CATEGORIES = ['ai', 'chat'];

const NATIVE_NOTE = "An agent marked 'Needs native program' cannot run on this phone. To use it, open a terminal, connect to your own computer with ssh, and run it there.";
const NATIVE_EMPTY = 'In the Google Play edition, agents that need a native program cannot run on the phone.';

const isAgent = (info?: RowInfo) => !!info?.categories.some(c => AGENT_CATEGORIES.includes(c.toLowerCase()));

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

type Props = {
  onOpen: (view: ViewRow) => void;
  onShowExtensions: () => void;
  /** Agent views open as editor tabs, and the active tab's view type. */
  openViews: ViewRow[];
  activeViewId: string | null;
  onSelectView: (viewType: string) => void;
  onCloseView: (viewType: string) => void;
  /** Webview panels of every extension; those of agents are sessions too. */
  webviewPanels: ExtWebviewDTO[];
  extPanelHandle: string | null;
  onSelectPanel: (handle: string) => void;
  onOpenFile: (entry: FileEntryDTO) => void;
};

/** The installed agents with their views, for screens outside the drawer. */
export function useAgentGroups(ids: string[]): ViewGroup[] {
  const infos = useExtensionInfos(ids);
  const names = listExtensions();
  const views = readRows();
  return ids.map(id => ({
    extensionId: id,
    name: names.find(e => e.id === id)?.name || id,
    info: infos[id],
    views: views.filter(v => v.extensionId === id),
  }));
}

/** What agents and sessions are doing, and the question before a session that is busy or unseen closes. */
export function useSessionStatus(close: (session: AgentSession) => void) {
  const styles = useStyles(makeStyles);
  const waiting = usePanels(s => s.waiting);
  const progress = useExtensionPrompts(s => s.progress);
  const [closing, setClosing] = useState<AgentSession | null>(null);
  const states = useAgentStates(s => s.states);
  const isWorking = (g: ViewGroup) => {
    const names = [g.name, g.extensionId].map(n => n.toLowerCase());
    return Object.values(progress).some(p => p.extensionName && names.includes(p.extensionName.toLowerCase()));
  };
  const statusOf = (g: ViewGroup) => (hasRequests(g.extensionId, waiting) ? 'Needs input' : isWorking(g) ? 'Working' : '');
  // BRcode sees which extension works, not which of its sessions.
  const statusIn = (s: AgentSession, sessions: AgentSession[], groups: ViewGroup[]) => {
    const group = groups.find(g => g.extensionId === s.extensionId);
    const own = group && sessions.filter(o => o.extensionId === s.extensionId).length === 1 ? statusOf(group) : '';
    return stateWord(states[s.key] ?? (own === 'Needs input' ? 'waiting' : own ? 'working' : undefined), s.signal);
  };
  const question = (
    <CardModal visible={!!closing} onClose={() => setClosing(null)} title="Close this session?">
      <Text style={styles.confirmText}>{closing ? `${closing.title} may be working, waits for you, or has something you have not seen.` : ''}</Text>
      <View style={styles.confirmRow}>
        <Pressable testID="close-session-cancel" accessibilityRole="button" accessibilityLabel="Cancel" style={styles.smallButton} onPress={() => setClosing(null)}>
          <Text style={styles.text}>Cancel</Text>
        </Pressable>
        <Pressable
          testID="close-session-confirm"
          accessibilityRole="button"
          accessibilityLabel={closing ? `Close ${closing.title}` : 'Close'}
          style={styles.smallButton}
          onPress={() => {
            setClosing(null);
            if (closing) {
              close(closing);
            }
          }}>
          <Text style={styles.text}>Close</Text>
        </Pressable>
      </View>
    </CardModal>
  );
  // It may be this one that works, so a busy agent asks for any of its sessions.
  const requestClose = (s: AgentSession, groups: ViewGroup[]) => {
    const group = groups.find(g => g.extensionId === s.extensionId);
    if (s.signal || (group && statusOf(group))) {
      setClosing(s);
    } else {
      close(s);
    }
  };
  return {statusOf, statusIn, requestClose, question};
}

/** The Agent drawer: new session, requests, open sessions, one row per AI or Chat extension, customizations. */
export function AgentPane(props: Props) {
  const {onOpen, onShowExtensions, openViews, activeViewId, onSelectView, onCloseView, webviewPanels, extPanelHandle, onSelectPanel, onOpenFile} = props;
  const {z, tokens} = useChrome();
  const styles = useStyles(makeStyles);
  const menu = useActionTray();
  const [picking, setPicking] = useState(false);
  const {starting, start: startSession} = useStartSession(onOpen, onSelectPanel);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [, bump] = useState(0);
  useEffect(() => subscribeContext(() => bump(n => n + 1)), []);
  const {statusOf, statusIn, requestClose, question} = useSessionStatus(s => closeSession(s, onCloseView));

  const start = (g: ViewGroup) => {
    setPicking(false);
    void startSession(g);
  };

  return (
    <>
      <ExtensionViewGroups
        onShowExtensions={onShowExtensions}
        emptyText="No agent extensions installed"
        emptyNote={capabilities().loader ? undefined : NATIVE_EMPTY}
        accept={isAgent}
        footer={<CustomizationsSection onOpenFile={onOpenFile} />}
        renderHeader={(groups, loading, hostStarting) => {
          const sessions = agentSessions(groups.map(g => g.extensionId), openViews, webviewPanels, listOpenViewWebviews());
          const groupOf = (s: AgentSession) => groups.find(g => g.extensionId === s.extensionId)!;
          return (
            <>
              <Pressable
                testID="new-session"
                accessibilityRole="button"
                accessibilityLabel="New session"
                style={styles.newSession}
                onPress={() => (groups.length === 1 ? start(groups[0]) : setPicking(true))}>
                <Icon name="add" size={z(18)} color={tokens.buttonFg} />
                <Text style={styles.newSessionText}>New session</Text>
              </Pressable>
              <AttentionCard extensionIds={groups.map(g => g.extensionId)} title="Needs input" testID="agent-needs-input" answerInPlace />
              <View testID="agent-sessions">
                {/* In the header's own line: the rows under it do not move. */}
                <Text numberOfLines={1} style={styles.section}>{hostStarting ? 'Sessions - Starting extensions...' : 'Sessions'}</Text>
                {sessions.length || starting || loading ? null : <Text style={styles.empty}>No sessions yet</Text>}
                {starting ? (
                  <View testID="agent-starting" style={styles.row} accessibilityLiveRegion="polite">
                    <ExtensionIcon uri={starting.group.info?.icon} size={z(24)} />
                    <Text style={[styles.muted, styles.grow]}>
                      {starting.failed ? `Could not start a ${starting.group.name} session` : `Starting ${starting.group.name}`}
                    </Text>
                    {starting.failed ? (
                      <Pressable
                        testID="agent-start-retry"
                        accessibilityRole="button"
                        accessibilityLabel={`Retry ${starting.group.name}`}
                        style={styles.smallButton}
                        onPress={() => start(starting.group)}>
                        <Text style={styles.text}>Retry</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
                {bySignal(sessions).map(s => (
                  <SessionRow
                    key={s.key}
                    session={s}
                    group={groupOf(s)}
                    status={statusIn(s, sessions, groups)}
                    selected={s.kind === 'panel' ? !activeViewId && s.id === extPanelHandle : s.id === activeViewId}
                    onPress={() => (s.kind === 'panel' ? onSelectPanel(s.id) : onSelectView(s.id))}
                    onMore={target => menu.open(target, [{label: 'Close session', onPress: () => requestClose(s, groups)}])}
                  />
                ))}
              </View>
              <Text style={styles.section}>Agents</Text>
              {groups.some(g => needsNative(g.extensionId)) ? <Text style={styles.empty}>{NATIVE_NOTE}</Text> : null}
              <NewSessionPicker visible={picking} groups={groups} sessions={sessions} onClose={() => setPicking(false)} onPick={start} />
            </>
          );
        }}
        renderGroup={g => {
          const views = visibleViews(g.views);
          const open = expanded === g.extensionId;
          return (
            <View testID={`agent-card-${g.extensionId}`} style={styles.card}>
              <Pressable
                testID={`agent-row-${g.extensionId}`}
                accessibilityRole="button"
                accessibilityLabel={[views.length === 1 ? `Open ${g.name}` : `${g.name}, ${views.length} views`, needsNative(g.extensionId) && NATIVE_TAG].filter(Boolean).join(', ')}
                accessibilityState={views.length === 1 ? undefined : {expanded: open}}
                style={styles.row}
                onPress={() => (views.length === 1 ? onOpen(views[0]) : setExpanded(open ? null : g.extensionId))}>
                <ExtensionIcon uri={g.info?.icon} size={z(24)} />
                <Text numberOfLines={1} style={[styles.name, styles.grow]}>
                  {g.name}
                </Text>
                {needsNative(g.extensionId) ? <NativeTag /> : null}
                <Text style={styles.muted}>{statusOf(g)}</Text>
                <Icon name={open ? 'chevron-down' : 'chevron-right'} size={z(18)} color={tokens.fgMuted} />
              </Pressable>
              {open && views.length > 1
                ? views.map(v => (
                    <Pressable
                      key={v.viewType}
                      testID={`${v.tree ? 'tree' : 'webview'}-provider-${v.viewType}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Open view ${v.title}`}
                      style={[styles.row, styles.viewRow]}
                      onPress={() => onOpen(v)}>
                      <Text numberOfLines={1} style={[styles.text, styles.grow]}>
                        {v.title}
                      </Text>
                    </Pressable>
                  ))
                : null}
            </View>
          );
        }}
      />
      <ActionTray tray={menu} label="Session menu" />
      {question}
    </>
  );
}

type RowTarget = Parameters<ReturnType<typeof useActionTray>['open']>[0];

function SessionRow(props: {session: AgentSession; group: ViewGroup; status: string; selected: boolean; onPress: () => void; onMore: (target: RowTarget) => void}) {
  const {session, group, status, selected, onPress, onMore} = props;
  const {z, tokens} = useChrome();
  const styles = useStyles(makeStyles);
  const more = useRef<HostInstance | null>(null);
  const detail = [shortAgentName(group.name), status].filter(Boolean).join(' - ');
  return (
    <View style={[styles.session, selected && styles.sessionSelected]}>
      <Pressable
        testID={`agent-session-${session.id}`}
        accessibilityRole="button"
        accessibilityLabel={[session.title, shortAgentName(group.name), status].filter(Boolean).join(', ')}
        accessibilityState={{selected}}
        style={[styles.row, styles.grow]}
        onPress={onPress}>
        <ExtensionIcon uri={group.info?.icon} size={z(24)} />
        <View style={styles.grow}>
          <Text numberOfLines={1} style={styles.name}>
            {session.title}
          </Text>
          <Text numberOfLines={1} style={session.signal ? styles.signal : styles.muted}>
            {detail}
          </Text>
        </View>
      </Pressable>
      <View ref={more} collapsable={false}>
        <Pressable
          testID={`agent-session-more-${session.id}`}
          accessibilityRole="button"
          accessibilityLabel={`More for ${session.title}`}
          style={styles.iconButton}
          onPress={() => more.current && onMore(more.current)}>
          <Icon name="kebab-vertical" size={z(18)} color={tokens.fgMuted} />
        </Pressable>
      </View>
    </View>
  );
}

/** The New session list: every agent by its full name. */
export function NewSessionPicker(props: {
  visible: boolean;
  groups: ViewGroup[];
  sessions: AgentSession[];
  onClose: () => void;
  onPick: (group: ViewGroup) => void;
}) {
  const {visible, groups, sessions, onClose, onPick} = props;
  return (
    <CardModal visible={visible} onClose={onClose} title="New session">
      {groups.map(g => (
        <NewSessionChoice
          key={g.extensionId}
          group={g}
          replaces={sessions.some(s => s.extensionId === g.extensionId && s.kind === 'view')}
          onPress={() => onPick(g)}
        />
      ))}
    </CardModal>
  );
}

/** One agent in the New session list; says so when its only conversation would be replaced. */
function NewSessionChoice({group, replaces, onPress}: {group: ViewGroup; replaces: boolean; onPress: () => void}) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  const [opensTab, setOpensTab] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void newSessionOf(group.extensionId).then(s => live && setOpensTab(s.opensTab));
    return () => {
      live = false;
    };
  }, [group.extensionId]);
  const warning = replaces && opensTab === false ? 'replaces the current conversation' : '';
  return (
    <Pressable
      testID={`new-session-${group.extensionId}`}
      accessibilityRole="button"
      accessibilityLabel={[group.name, needsNative(group.extensionId) && NATIVE_TAG, warning].filter(Boolean).join(' - ')}
      style={styles.row}
      onPress={onPress}>
      <ExtensionIcon uri={group.info?.icon} size={z(24)} />
      <View style={styles.grow}>
        <Text style={styles.name}>{group.name}</Text>
        {needsNative(group.extensionId) ? <NativeTag /> : null}
        {warning ? <Text style={styles.muted}>{warning}</Text> : null}
      </View>
    </Pressable>
  );
}

const CUSTOM_KINDS = [
  {key: 'instructions', title: 'Instructions'},
  {key: 'skills', title: 'Skills'},
  {key: 'mcpFiles', title: 'MCP Servers'},
] as const;

/** Instruction files and MCP servers of the workspace, and skills of the workspace and the home folder; a row opens its file list, a file opens in the editor. */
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
              style={styles.row}
              onPress={() => setExpanded(open ? null : key)}>
              <Text style={[styles.text, styles.grow]}>{title}</Text>
              <Text style={styles.muted}>{count(key)}</Text>
            </Pressable>
            {open
              ? files.map((f, i) => (
                  <React.Fragment key={f.uri}>
                    {f.skill && f.skill.group !== files[i - 1]?.skill?.group ? <Text style={styles.group}>{f.skill.group}</Text> : null}
                    <Pressable
                      testID={`customization-file-${f.label}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${f.skill?.name ?? f.label}`}
                      style={[styles.row, styles.fileRow]}
                      onPress={() => onOpenFile(f)}>
                      <Text numberOfLines={1} style={styles.muted}>
                        {f.skill?.name ?? f.label}
                      </Text>
                    </Pressable>
                  </React.Fragment>
                ))
              : null}
          </React.Fragment>
        );
      })}
    </View>
  );
}

// The Agents window spec asks for 48 dp targets; the app's own minimum is 44.
const AGENT_TARGET = 48;

const makeStyles = ({tokens, z, tap: appTap}: Chrome) => {
  const tap = Math.max(AGENT_TARGET, appTap);
  return StyleSheet.create({
    newSession: {
      minHeight: tap,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: z(8),
      margin: z(12),
      marginBottom: 0,
      borderRadius: 4,
      backgroundColor: tokens.primaryBg,
    },
    newSessionText: {color: tokens.buttonFg, fontSize: z(15), fontWeight: '600'},
    section: {color: tokens.fgMuted, fontSize: z(12), fontWeight: '600', marginHorizontal: z(12), marginTop: z(16), marginBottom: z(4)},
    empty: {color: tokens.fgMuted, fontSize: z(13), marginHorizontal: z(12), marginVertical: z(8)},
    card: {marginHorizontal: z(12), marginTop: z(8), ...box(tokens), borderRadius: 4, backgroundColor: tokens.card},
    session: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: z(12),
      marginTop: z(8),
      ...box(tokens),
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
    sessionSelected: {borderColor: tokens.primaryBg},
    row: {minHeight: tap, flexDirection: 'row', alignItems: 'center', gap: z(12), paddingHorizontal: z(12), paddingVertical: z(4)},
    viewRow: {paddingLeft: z(48), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tokens.outline},
    fileRow: {paddingLeft: z(44)},
    group: {color: tokens.fgMuted, fontSize: z(11), fontWeight: '600', paddingLeft: z(28), paddingTop: z(4)},
    iconButton: {minHeight: tap, minWidth: tap, alignItems: 'center', justifyContent: 'center'},
    smallButton: {minHeight: tap, minWidth: tap, paddingHorizontal: z(16), alignItems: 'center', justifyContent: 'center', ...box(tokens), borderRadius: 4},
    confirmText: {color: tokens.fgSoft, fontSize: z(14), marginVertical: z(8)},
    confirmRow: {flexDirection: 'row', justifyContent: 'flex-end', gap: z(12), marginTop: z(8)},
    grow: {flex: 1},
    name: {color: tokens.fgDim, fontSize: z(14), fontWeight: '600'},
    muted: {color: tokens.fgMuted, fontSize: z(13)},
    text: {color: tokens.fgDim, fontSize: z(13)},
    signal: {color: tokens.fg, fontSize: z(13), fontWeight: '600'},
  });
};
