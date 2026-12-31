/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useState, type ReactNode} from 'react';
import {ScrollView, StyleSheet, Text, View, type HostInstance} from 'react-native';
import {refresh, useRemote} from '../../host/ssh/store';
import {useWorkspaceStore} from '../../services/workspaceStore';
import {Icon} from '../Icon';
import type {IconName} from '../icons';
import {Pressable} from '../Pressable';
import {ActionTray, useActionTray, type MenuItem} from '../shell/DropTray';
import {useShared} from '../shell/styles';
import {useChrome, useStyles, type Chrome} from '../shell/useChrome';
import {Twistie} from '../TreeRow';
import * as actions from './actions';

function IconButton({icon, label, onPress}: {icon: IconName; label: string; onPress: (target: HostInstance | null) => void}) {
  const {z} = useChrome();
  const styles = useStyles(makeStyles);
  const [target, setTarget] = useState<HostInstance | null>(null);
  return (
    <Pressable ref={setTarget} style={styles.button} onPress={() => onPress(target)} accessibilityRole="button" accessibilityLabel={label}>
      <Icon name={icon} size={z(18)} />
    </Pressable>
  );
}

function Section({title, buttons, children}: {title: string; buttons: ReactNode; children: ReactNode}) {
  const styles = useStyles(makeStyles);
  const [closed, setClosed] = useState(false);
  return (
    <View>
      <View style={styles.header}>
        <Pressable
          style={styles.title}
          onPress={() => setClosed(!closed)}
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{expanded: !closed}}>
          <Twistie open={!closed} />
          <Text style={styles.titleText}>{title}</Text>
        </Pressable>
        {buttons}
      </View>
      {closed ? null : children}
    </View>
  );
}

function Row(props: {label: string; detail?: string; onPress?: () => void; onMenu: (target: HostInstance | null) => void; button: ReactNode}) {
  const styles = useStyles(makeStyles);
  const [target, setTarget] = useState<HostInstance | null>(null);
  return (
    <View style={styles.row}>
      <Pressable
        ref={setTarget}
        style={styles.main}
        onPress={props.onPress ?? (() => props.onMenu(target))}
        onLongPress={() => props.onMenu(target)}
        accessibilityRole="button"
        accessibilityLabel={props.label}>
        <Text style={styles.name} numberOfLines={1}>
          {props.label}
        </Text>
        {props.detail ? (
          <Text style={styles.detail} numberOfLines={1}>
            {props.detail}
          </Text>
        ) : null}
      </Pressable>
      {props.button}
    </View>
  );
}

function Action({label, onPress}: {label: string; onPress: () => void}) {
  const shared = useShared();
  const styles = useStyles(makeStyles);
  return (
    <Pressable style={shared.menuRow} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[shared.menuLabel, styles.link]}>{label}</Text>
    </Pressable>
  );
}

/** The side bar page: saved machines and keys. `onLeave` closes the drawer that covers a new terminal. */
export function RemoteExplorer({shown, onLeave}: {shown: boolean; onLeave?: () => void}) {
  const styles = useStyles(makeStyles);
  const {loading, machines, keys, error, failed} = useRemote();
  const tray = useActionTray();
  // A save of the configuration file clears `dirty`: read the files again.
  const dirty = useWorkspaceStore(s => s.dirty);
  useEffect(() => {
    if (shown && !dirty) {
      void refresh();
    }
  }, [shown, dirty]);

  const machineMenu = (name: string): MenuItem[] => [
    {label: 'Open Terminal', onPress: () => void actions.connect(name, onLeave)},
    {label: 'Add Public Key to Host...', onPress: () => void actions.addPublicKey(name, onLeave)},
    {label: 'Remove Saved Host Key...', onPress: () => void actions.removeHostKey(name)},
    {label: 'Open SSH Configuration File...', onPress: () => void actions.openConfig()},
  ];
  const keyMenu = (name: string): MenuItem[] => [
    {label: 'Copy Public Key', onPress: () => void actions.copyPublicKey(name, onLeave)},
    {label: 'Delete Key...', onPress: () => void actions.deleteKey(name)},
  ];
  const progress = loading ? <View style={styles.progress} accessibilityLabel="Loading" /> : null;

  return (
    <ScrollView testID="activity-remote" keyboardShouldPersistTaps="handled">
      <Section
        title="SSH TARGETS"
        buttons={
          <>
            <IconButton icon="add" label="Add New SSH Host" onPress={() => void actions.addHost()} />
            <IconButton icon="settings-gear" label="Configure" onPress={() => void actions.openConfig()} />
            <IconButton icon="refresh" label="Refresh" onPress={() => void refresh()} />
          </>
        }>
        {progress}
        {failed ? <Text style={styles.error}>{failed}</Text> : null}
        {failed ? <Action label="Refresh" onPress={() => void refresh()} /> : null}
        {error ? (
          <>
            <Text style={styles.error}>{error.message}</Text>
            <Text style={styles.note}>{error.detail}</Text>
            <Action label="Open SSH Configuration File" onPress={() => void actions.openConfig()} />
          </>
        ) : null}
        {!loading && !error && !failed && machines.length === 0 ? (
          <>
            <Text style={styles.note}>No SSH hosts yet</Text>
            <Action label="Add New SSH Host" onPress={() => void actions.addHost()} />
          </>
        ) : null}
        {machines.map(m => (
          <Row
            key={m.name}
            label={m.name}
            detail={m.detail}
            onPress={() => void actions.connect(m.name, onLeave)}
            onMenu={target => tray.open(target, machineMenu(m.name))}
            button={<IconButton icon="kebab-vertical" label={`More actions for ${m.name}`} onPress={target => tray.open(target, machineMenu(m.name))} />}
          />
        ))}
      </Section>
      <Section
        title="SSH KEYS"
        buttons={
          <>
            <IconButton icon="key" label="New Key" onPress={() => void actions.newKey(onLeave)} />
            <IconButton icon="desktop-download" label="Import Key" onPress={() => void actions.importKey()} />
          </>
        }>
        {progress}
        {!loading && keys.length === 0 ? (
          <>
            <Text style={styles.note}>No SSH keys yet</Text>
            <Action label="New Key" onPress={() => void actions.newKey(onLeave)} />
            <Action label="Import Key" onPress={() => void actions.importKey()} />
          </>
        ) : null}
        {keys.map(k => (
          <Row
            key={k.name}
            label={k.name}
            detail={k.type}
            onMenu={target => tray.open(target, keyMenu(k.name))}
            button={<IconButton icon="copy" label="Copy Public Key" onPress={() => void actions.copyPublicKey(k.name, onLeave)} />}
          />
        ))}
        {keys.length ? <Text style={styles.note}>{actions.keyNotice(keys.length)}</Text> : null}
      </Section>
      <ActionTray tray={tray} label="Remote actions" />
    </ScrollView>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) => {
  const target = Math.max(48, tap);
  return StyleSheet.create({
    header: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end'},
    title: {flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: z(6), paddingLeft: z(8), minHeight: target},
    titleText: {color: tokens.fg, fontWeight: '700', fontSize: z(14)},
    button: {minWidth: target, minHeight: target, alignItems: 'center', justifyContent: 'center'},
    row: {flexDirection: 'row', alignItems: 'center'},
    main: {flex: 1, minHeight: target, justifyContent: 'center', paddingHorizontal: z(24)},
    name: {color: tokens.fg, fontSize: z(15)},
    detail: {color: tokens.fgMuted, fontSize: z(13)},
    note: {color: tokens.fgMuted, fontSize: z(13), paddingHorizontal: z(16), paddingVertical: z(8)},
    error: {color: tokens.error, fontSize: z(14), paddingHorizontal: z(16), paddingVertical: z(8)},
    link: {color: tokens.link},
    progress: {height: 2, backgroundColor: tokens.primaryBg},
  });
};
