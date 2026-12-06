/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useEffect, useState} from 'react';
import {ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {
  ScmError,
  commit,
  discard,
  initScm,
  log,
  refreshScm,
  setIdentity,
  stage,
  unstage,
  type ScmChangeDTO,
  type ScmLogEntryDTO,
  type ScmStateDTO,
} from '../host/scm';
import {Icon} from './Icon';
import type {IconName} from './icons';

export function nameOf(change: ScmChangeDTO): string {
  return change.uri.split('/').filter(Boolean).pop() ?? change.uri;
}

/** Resolves true only on the destructive button; Cancel or dismiss resolve false. */
export function confirmDiscard(names: string[]): Promise<boolean> {
  return new Promise(resolve =>
    Alert.alert(
      'Discard changes?',
      `${names.join(', ')}\n\nThis cannot be undone.`,
      [
        {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
        {text: 'Discard', style: 'destructive', onPress: () => resolve(true)},
      ],
      {cancelable: true, onDismiss: () => resolve(false)},
    ),
  );
}

/** Source Control sidebar (U5): status groups, stage/unstage/discard, commit, identity prompt, log. */
export function ScmView({
  scm,
  onOpenDiff,
  onStatus,
}: {
  scm: ScmStateDTO;
  onOpenDiff: (change: ScmChangeDTO) => void;
  onStatus: (message: string) => void;
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsIdentity, setNeedsIdentity] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [entries, setEntries] = useState<ScmLogEntryDTO[]>([]);

  useEffect(() => {
    if (scm.code || scm.error) {
      setEntries([]);
      return;
    }
    log().then(setEntries, () => setEntries([]));
  }, [scm]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      return true;
    } catch (err) {
      if (err instanceof ScmError && err.code === 'NEEDS_IDENTITY') {
        setNeedsIdentity(true);
      }
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const onCommit = async () => {
    const ok = await run(async () => {
      if (needsIdentity) {
        await setIdentity(name, email);
        setNeedsIdentity(false);
      }
      await commit(message);
    });
    if (ok) {
      setMessage('');
      onStatus('Committed');
    }
  };

  if (scm.code === 'NO_REPO') {
    return (
      <View testID="activity-scm" style={styles.box}>
        <Text style={styles.note}>The workspace folder is not a git repository.</Text>
        <Pressable
          onPress={() => void run(initScm)}
          disabled={busy}
          style={styles.primary}
          accessibilityRole="button"
          accessibilityLabel="Git: Initialize Repository"
        >
          <Text style={styles.primaryLabel}>Initialize Repository</Text>
        </Pressable>
      </View>
    );
  }
  if (scm.error) {
    return (
      <View testID="activity-scm" style={styles.box}>
        <Text style={styles.err}>{scm.error}</Text>
        <Pressable
          onPress={() => void refreshScm()}
          style={styles.primary}
          accessibilityRole="button"
          accessibilityLabel="Git: Refresh"
        >
          <Text style={styles.primaryLabel}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  const staged = scm.changes.filter(c => c.staged);
  const unstaged = scm.changes.filter(c => !c.staged);
  const row = (change: ScmChangeDTO, actions: Array<[IconName, string, () => Promise<unknown>]>) => (
    <View key={`${change.staged}:${change.uri}`} style={styles.row}>
      <Pressable
        onPress={() => onOpenDiff(change)}
        style={styles.rowHit}
        accessibilityRole="button"
        accessibilityLabel={`${change.status} ${nameOf(change)}`}
      >
        <Text style={styles.rowLabel} numberOfLines={1}>
          {nameOf(change)}
        </Text>
        <Text style={styles.rowStatus}>{change.status}</Text>
      </Pressable>
      {actions.map(([icon, label, fn]) => (
        <Pressable
          key={label}
          onPress={() => void run(fn)}
          disabled={busy}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel={`${label} ${nameOf(change)}`}
        >
          <Icon name={icon} size={18} />
        </Pressable>
      ))}
    </View>
  );

  return (
    <ScrollView testID="activity-scm" style={styles.box} keyboardShouldPersistTaps="handled">
      <View style={styles.headRow}>
        <Text style={styles.note}>{scm.branch ?? 'detached'}</Text>
        {scm.ahead || scm.behind ? (
          <Text style={styles.note}>{` ${scm.ahead} ahead, ${scm.behind} behind`}</Text>
        ) : null}
        <View style={styles.flex} />
        {busy ? <ActivityIndicator color="#007acc" /> : null}
        <Pressable
          onPress={() => void run(refreshScm)}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Git: Refresh"
        >
          <Icon name="refresh" size={18} />
        </Pressable>
      </View>
      {needsIdentity ? (
        <>
          <Text style={styles.note}>Set your git name and email to commit.</Text>
          <TextInput
            testID="scm-name"
            value={name}
            onChangeText={setName}
            placeholder="Name"
            placeholderTextColor="#777"
            autoCapitalize="none"
            style={styles.input}
          />
          <TextInput
            testID="scm-email"
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor="#777"
            autoCapitalize="none"
            keyboardType="email-address"
            style={styles.input}
          />
        </>
      ) : null}
      <TextInput
        testID="scm-message"
        value={message}
        onChangeText={setMessage}
        placeholder="Message"
        placeholderTextColor="#777"
        style={styles.input}
      />
      <Pressable
        testID="scm-commit"
        onPress={() => void onCommit()}
        disabled={busy || !message.trim() || staged.length === 0}
        style={[styles.primary, (busy || !message.trim() || staged.length === 0) && styles.disabled]}
        accessibilityRole="button"
        accessibilityLabel="Commit"
      >
        <Icon name="check" size={18} color="#fff" />
        <Text style={styles.primaryLabel}>Commit</Text>
      </Pressable>
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {staged.length ? <Text style={styles.group}>Staged Changes</Text> : null}
      {staged.map(c => row(c, [['remove', 'Unstage', () => unstage([c])]]))}
      {unstaged.length ? <Text style={styles.group}>Changes</Text> : null}
      {unstaged.map(c =>
        row(c, [
          ['discard', 'Discard', () => discard([c], confirmDiscard)],
          ['add', 'Stage', () => stage([c])],
        ]),
      )}
      {!scm.changes.length ? <Text style={styles.note}>No changes.</Text> : null}
      {entries.length ? <Text style={styles.group}>Commits</Text> : null}
      {entries.map(e => (
        <Text key={e.hash} testID={`scm-log-${e.hash}`} style={styles.logRow} numberOfLines={1}>
          <Text style={styles.hash}>{e.hash} </Text>
          {e.subject}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  box: {flex: 1, paddingHorizontal: 16, paddingTop: 8},
  flex: {flex: 1},
  headRow: {flexDirection: 'row', alignItems: 'center'},
  note: {color: '#888', fontSize: 14, marginVertical: 4},
  err: {color: '#f48771', marginVertical: 6},
  input: {backgroundColor: '#1e1e1e', color: '#fff', minHeight: 44, paddingHorizontal: 10, borderRadius: 4, marginBottom: 8},
  primary: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: '#007acc',
    borderRadius: 4,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4,
  },
  primaryLabel: {color: '#fff', fontWeight: '700'},
  disabled: {opacity: 0.5},
  group: {color: '#bbb', fontSize: 12, fontWeight: '700', marginTop: 12, textTransform: 'uppercase'},
  row: {flexDirection: 'row', alignItems: 'center'},
  rowHit: {flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center'},
  rowLabel: {flex: 1, color: '#eee', fontSize: 15},
  rowStatus: {color: '#73c991', fontWeight: '700', marginHorizontal: 8},
  iconBtn: {minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center'},
  logRow: {color: '#ccc', minHeight: 32, textAlignVertical: 'center'},
  hash: {color: '#888'},
});
