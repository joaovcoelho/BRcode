/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useEffect, useReducer, useState} from 'react';
import {ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import {getPublishedIdentity} from '../core/workspace';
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
import {FileIcon} from './FileIcon';
import {Icon} from './Icon';
import type {IconName} from './icons';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {usePreviewed} from './shell/PageLayers';
import {TextInput} from './TextInput';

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

/** Resolves true only on Stage All & Commit; Cancel or dismiss resolve false. */
export function confirmStageAll(): Promise<boolean> {
  return new Promise(resolve =>
    Alert.alert(
      'No staged changes',
      'There are no staged changes to commit. Stage all your changes and commit them?',
      [
        {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
        {text: 'Stage All & Commit', onPress: () => resolve(true)},
      ],
      {cancelable: true, onDismiss: () => resolve(false)},
    ),
  );
}

// Unsent commit messages by repository folder, for the life of the app.
const drafts = new Map<string, string>();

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
  const {tokens, z} = useChrome();
  const styles = useStyles(makeStyles);
  const repo = getPublishedIdentity()?.posixRoot ?? '';
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const message = drafts.get(repo) ?? '';
  const setMessage = (text: string) => {
    drafts.set(repo, text);
    redraw();
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needsIdentity, setNeedsIdentity] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [entries, setEntries] = useState<ScmLogEntryDTO[]>([]);

  const previewed = usePreviewed();
  useEffect(() => {
    if (previewed) {
      return;
    }
    if (scm.code || scm.error) {
      setEntries([]);
      return;
    }
    log().then(setEntries, () => setEntries([]));
  }, [scm, previewed]);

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
    const hasStaged = scm.changes.some(c => c.staged);
    if (!hasStaged && !(await confirmStageAll())) {
      return;
    }
    const ok = await run(async () => {
      if (needsIdentity) {
        await setIdentity(name, email);
        setNeedsIdentity(false);
      }
      if (!hasStaged) {
        await stage(scm.changes.filter(c => !c.staged));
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
  const commitOff = busy || !message.trim() || scm.changes.length === 0;
  const row = (change: ScmChangeDTO, actions: Array<[IconName, string, () => Promise<unknown>]>) => (
    <View key={`${change.staged}:${change.uri}`} style={styles.row}>
      <Pressable
        onPress={() => onOpenDiff(change)}
        style={styles.rowHit}
        accessibilityRole="button"
        accessibilityLabel={`${change.status} ${nameOf(change)}`}
      >
        <FileIcon name={change.uri} />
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
          <Icon name={icon} size={z(18)} />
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
        {busy ? <ActivityIndicator color={tokens.accent} /> : null}
        <Pressable
          onPress={() => void run(refreshScm)}
          style={styles.iconBtn}
          accessibilityRole="button"
          accessibilityLabel="Git: Refresh"
        >
          <Icon name="refresh" size={z(18)} />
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
            placeholderTextColor={tokens.placeholder}
            style={styles.input}
          />
          <TextInput
            testID="scm-email"
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor={tokens.placeholder}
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
        placeholderTextColor={tokens.placeholder}
        style={styles.input}
      />
      <Pressable
        testID="scm-commit"
        onPress={() => void onCommit()}
        disabled={commitOff}
        style={[styles.primary, commitOff && styles.disabled]}
        accessibilityRole="button"
        accessibilityLabel="Commit"
      >
        <Icon name="check" size={z(18)} color={tokens.buttonFg} />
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

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    box: {flex: 1, paddingHorizontal: z(16), paddingTop: z(8)},
    flex: {flex: 1},
    headRow: {flexDirection: 'row', alignItems: 'center'},
    note: {color: tokens.fgMuted, fontSize: z(14), marginVertical: z(4)},
    err: {color: tokens.errorAlt, marginVertical: z(6), fontSize: z(14)},
    input: {
      backgroundColor: tokens.inputBg,
      borderWidth: 1,
      borderColor: tokens.fieldBorder,
      color: tokens.fg,
      minHeight: tap,
      paddingHorizontal: z(10),
      borderRadius: 4,
      marginBottom: z(8),
    },
    primary: {
      flexDirection: 'row',
      gap: z(6),
      backgroundColor: tokens.buttonBg,
      borderRadius: 4,
      minHeight: tap,
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: z(4),
    },
    primaryLabel: {color: tokens.buttonFg, fontWeight: '700', fontSize: z(14)},
    disabled: {opacity: 0.5},
    group: {color: tokens.fgMuted, fontSize: z(12), fontWeight: '700', marginTop: z(12), textTransform: 'uppercase'},
    row: {flexDirection: 'row', alignItems: 'center'},
    rowHit: {flex: 1, minHeight: tap, flexDirection: 'row', alignItems: 'center', gap: z(6)},
    rowLabel: {flex: 1, color: tokens.fgSoft, fontSize: z(15)},
    rowStatus: {color: tokens.added, fontWeight: '700', marginHorizontal: z(8), fontSize: z(14)},
    iconBtn: {minWidth: tap, minHeight: tap, alignItems: 'center', justifyContent: 'center'},
    logRow: {color: tokens.fgDim, minHeight: z(32), textAlignVertical: 'center', fontSize: z(14)},
    hash: {color: tokens.fgMuted},
  });
