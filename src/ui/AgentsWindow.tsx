/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useRef, useState} from 'react';
import {StyleSheet, Text, View, type HostInstance} from 'react-native';
import {Pressable} from './Pressable';
import {needsNative} from '../host/extensions';
import {NATIVE_TAG, NativeTag} from './NativeTag';
import {NewSessionPicker, useSessionStatus} from './AgentPane';
import type {AgentSession} from './agentSessions';
import {Icon} from './Icon';
import {ExtensionIcon, type ViewGroup} from './WebviewViewsPane';
import {ActionTray, useActionTray, useTrayAnchor, type MenuItem} from './shell/DropTray';
import {RunMenu} from './shell/RunMenu';
import type {MenuCommands} from './shell/WorkbenchMenu';
import {useStyles, useChrome, type Chrome} from './shell/useChrome';
import type {Starting} from './useStartSession';

const BAR_HEIGHT = 56;
const TARGET = 48;

/** The one bar of the Agents Window: back, session title, workspace changes, new session, more. */
export function AgentsBar(props: {
  session: AgentSession | undefined;
  sessions: AgentSession[];
  groups: ViewGroup[];
  changes: number;
  /** The app bar's actions by their names there, so none is lost while this bar replaces it. */
  appActions: MenuItem[];
  commands: MenuCommands;
  onAppMenu: (target: HostInstance) => void;
  onBack: () => void;
  onSessions: () => void;
  onChanges: () => void;
  onStart: (group: ViewGroup) => void;
  onCloseSession: (session: AgentSession) => void;
}) {
  const {session, sessions, groups, changes, appActions, commands, onAppMenu, onBack, onSessions, onChanges, onStart, onCloseSession} = props;
  const {zb, tokens} = useChrome();
  const styles = useStyles(makeStyles);
  const menu = useActionTray();
  const runTray = useTrayAnchor();
  const more = useRef<HostInstance | null>(null);
  const [picking, setPicking] = useState(false);
  const {requestClose, question} = useSessionStatus(onCloseSession);
  const group = groups.find(g => g.extensionId === session?.extensionId);
  const files = `${changes} ${changes === 1 ? 'file' : 'files'}`;
  return (
    <View testID="agents-bar" style={styles.bar}>
      <Pressable testID="agents-back" accessibilityRole="button" accessibilityLabel="Back to editor" style={styles.icon} onPress={onBack}>
        <Icon name="arrow-left" size={zb(24)} />
      </Pressable>
      <Pressable
        testID="agents-title"
        accessibilityRole="button"
        accessibilityLabel={session ? `${[session.title, group?.name].filter(Boolean).join(', ')}. Show sessions` : 'Show sessions'}
        style={styles.titleHit}
        onPress={onSessions}>
        {group ? <ExtensionIcon uri={group.info?.icon} size={zb(18)} /> : null}
        <Text numberOfLines={1} style={styles.title}>
          {session?.title ?? 'Agents'}
        </Text>
        <Icon name="chevron-down" size={zb(18)} color={tokens.fgMuted} />
      </Pressable>
      <Pressable testID="agents-changes" accessibilityRole="button" accessibilityLabel={`Changes in the workspace, ${files}`} style={styles.changes} onPress={onChanges}>
        <Icon name="source-control" size={zb(18)} />
        {changes ? <Text style={styles.count}>{changes}</Text> : null}
      </Pressable>
      <Pressable
        testID="agents-new"
        accessibilityRole="button"
        accessibilityLabel="New session"
        style={styles.icon}
        onPress={() => (groups.length === 1 ? onStart(groups[0]) : setPicking(true))}>
        <Icon name="add" size={zb(20)} />
      </Pressable>
      <View ref={more} collapsable={false}>
        <Pressable
          testID="agents-more"
          accessibilityRole="button"
          accessibilityLabel="More"
          style={styles.icon}
          onPress={() => {
            const target = more.current;
            if (!target) {
              return;
            }
            const app: MenuItem[] = [
              ...appActions,
              {label: 'Run', onPress: () => runTray.open(target)},
              {label: 'Menu', onPress: () => onAppMenu(target)},
            ];
            menu.open(target, session ? [[{label: 'Close session', onPress: () => requestClose(session, groups)}], app] : [app]);
          }}>
          <Icon name="kebab-vertical" size={zb(20)} />
        </Pressable>
      </View>
      {question}
      <ActionTray tray={menu} label="More" />
      <RunMenu anchor={runTray.anchor} onClose={runTray.close} commands={commands} />
      <NewSessionPicker
        visible={picking}
        groups={groups}
        sessions={sessions}
        onClose={() => setPicking(false)}
        onPick={g => {
          setPicking(false);
          onStart(g);
        }}
      />
    </View>
  );
}

/** The window with no session: what is starting, or one button per agent. */
export function AgentsEmpty({groups, starting, onStart}: {groups: ViewGroup[]; starting: Starting | null; onStart: (group: ViewGroup) => void}) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  const note = !starting ? 'No sessions yet' : starting.failed ? `Could not start a ${starting.group.name} session` : `Starting ${starting.group.name}`;
  return (
    <View testID="agents-empty" style={styles.emptyBox}>
      <Text accessibilityLiveRegion="polite" style={styles.emptyText}>
        {note}
      </Text>
      {starting && !starting.failed
        ? null
        : groups.map(g => (
            <Pressable
              key={g.extensionId}
              testID={`agents-start-${g.extensionId}`}
              accessibilityRole="button"
              accessibilityLabel={needsNative(g.extensionId) ? `New ${g.name} session, ${NATIVE_TAG}` : `New ${g.name} session`}
              style={styles.agent}
              onPress={() => onStart(g)}>
              <ExtensionIcon uri={g.info?.icon} size={z(24)} />
              <View style={styles.agentTexts}>
                <Text numberOfLines={1} style={styles.agentName}>
                  {g.name}
                </Text>
                {needsNative(g.extensionId) ? <NativeTag /> : null}
              </View>
            </Pressable>
          ))}
    </View>
  );
}

/** Under the bar while a further session starts, or when it did not. */
export function AgentsStarting({starting, onRetry}: {starting: Starting; onRetry: (group: ViewGroup) => void}) {
  const styles = useStyles(makeStyles);
  const {group, failed} = starting;
  return (
    <View testID="agents-starting" accessibilityLiveRegion="polite" style={styles.startStrip}>
      <Text numberOfLines={1} style={styles.startText}>
        {failed ? `Could not start a ${group.name} session` : `Starting ${group.name}`}
      </Text>
      {failed ? (
        <Pressable testID="agents-start-retry" accessibilityRole="button" accessibilityLabel={`Retry ${group.name}`} style={styles.retry} onPress={() => onRetry(group)}>
          <Text style={styles.backText}>Retry</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Shown over a file or comparison opened from the window. */
export function BackToAgents({onPress}: {onPress: () => void}) {
  const {zb} = useChrome();
  const styles = useStyles(makeStyles);
  return (
    <Pressable testID="back-to-agents" accessibilityRole="button" accessibilityLabel="Back to Agents" style={styles.backStrip} onPress={onPress}>
      <Icon name="arrow-left" size={zb(24)} />
      <Text style={styles.backText}>Back to Agents</Text>
    </Pressable>
  );
}

const makeStyles = ({tokens, z, zb}: Chrome) =>
  StyleSheet.create({
    bar: {
      height: BAR_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: tokens.titleBar,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: tokens.border,
    },
    icon: {width: TARGET, height: TARGET, alignItems: 'center', justifyContent: 'center'},
    titleHit: {flex: 1, minWidth: 0, minHeight: TARGET, flexDirection: 'row', alignItems: 'center', gap: 8},
    title: {flexShrink: 1, color: tokens.fg, fontSize: zb(15), fontWeight: '600'},
    changes: {minWidth: TARGET, height: TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 8},
    count: {color: tokens.fg, fontSize: zb(13), fontWeight: '600'},
    emptyBox: {flex: 1, justifyContent: 'center', padding: z(24), gap: z(12), backgroundColor: tokens.bg},
    emptyText: {color: tokens.fgSoft, fontSize: z(16), textAlign: 'center', marginBottom: z(8)},
    agent: {
      minHeight: Math.max(TARGET, z(TARGET)),
      flexDirection: 'row',
      alignItems: 'center',
      gap: z(12),
      paddingHorizontal: z(16),
      borderWidth: 1,
      borderColor: tokens.fgMuted,
      borderRadius: 4,
      backgroundColor: tokens.card,
    },
    agentTexts: {flexShrink: 1},
    agentName: {flex: 1, color: tokens.fg, fontSize: z(15)},
    backStrip: {minHeight: TARGET, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, backgroundColor: tokens.titleBar},
    startStrip: {minHeight: TARGET, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, backgroundColor: tokens.titleBar},
    startText: {flex: 1, color: tokens.fgSoft, fontSize: zb(14)},
    retry: {minWidth: TARGET, minHeight: TARGET, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12},
    backText: {color: tokens.fg, fontSize: zb(14), fontWeight: '600'},
  });
