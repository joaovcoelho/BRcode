/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import { useEffect, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Pressable } from './Pressable';
import {
  cancelSync,
  getMirrorStatus,
  subscribeMirror,
  syncWorkspace,
  type MirrorStatusDTO,
} from '../host/mirror';
import { getWorkspaceIdentity } from '../host/workspace';
import { useWorkspaceStore } from '../services/workspaceStore';
import { SafeModal } from './overlays/SafeModal';
import { useStyles, type Chrome } from './shell/useChrome';

const TOAST_MS = 8000;

function readStatus(): MirrorStatusDTO | null {
  return getWorkspaceIdentity() ? getMirrorStatus() : null;
}

function useMirrorStatus(): MirrorStatusDTO | null {
  const identity = useWorkspaceStore((s) => s.identity);
  const [status, setStatus] = useState(readStatus);
  useEffect(() => {
    setStatus(readStatus());
    return subscribeMirror(() => setStatus(readStatus()));
  }, [identity]);
  return status;
}

export function syncLabel(status: MirrorStatusDTO): string {
  if (status.syncing) {
    return status.progress?.total
      ? `Syncing ${status.progress.done}/${status.progress.total}`
      : 'Syncing…';
  }
  const failed = status.errors?.length ?? 0;
  if (failed) {
    return `${failed} sync error${failed === 1 ? '' : 's'}`;
  }
  return status.lastSyncError ? 'Sync failed' : 'Synced';
}

/** Status-bar item: sync state, tap for the per-path error list. Also owns the first-open progress view. */
export function SyncStatus() {
  const status = useMirrorStatus();
  const [listOpen, setListOpen] = useState(false);
  const styles = useStyles(makeStyles);

  useEffect(() => {
    // KTD4 sync point: app resume runs a full three-way sync.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && getWorkspaceIdentity()?.safTreeUri) {
        void syncWorkspace();
      }
    });
    return () => sub.remove();
  }, []);

  if (!status || status.policy !== 'mirror') {
    return null;
  }
  const failing = !!status.lastSyncError;
  const initial = status.syncing && status.progress?.initial;

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Workspace sync: ${syncLabel(status)}`}
        hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
        onPress={() => (failing ? setListOpen(true) : void syncWorkspace())}
      >
        <Text style={[styles.item, failing && styles.itemError]}>{syncLabel(status)}</Text>
      </Pressable>

      <SafeModal visible={!!initial} onRequestClose={cancelSync}>
        <View style={styles.scrim}>
          <View style={styles.card}>
            <Text style={styles.title}>Copying folder into the workspace</Text>
            <Text style={styles.body}>
              {status.progress?.done ?? 0} of {status.progress?.total ?? 0} files
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel sync"
              style={styles.button}
              onPress={cancelSync}
            >
              <Text style={styles.buttonLabel}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </SafeModal>

      <SafeModal visible={listOpen} onRequestClose={() => setListOpen(false)}>
        <View style={styles.scrim}>
          <View style={styles.card}>
            <Text style={styles.title}>Sync problems</Text>
            <ScrollView style={styles.list}>
              {status.errors?.length ? (
                status.errors.map((e) => (
                  <View key={e.path} style={styles.row}>
                    <Text style={styles.path}>{e.path || '(workspace)'}</Text>
                    <Text style={styles.body}>{e.reason}</Text>
                  </View>
                ))
              ) : (
                <Text style={styles.body}>{status.lastSyncError}</Text>
              )}
            </ScrollView>
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Retry sync"
                style={styles.button}
                onPress={() => {
                  setListOpen(false);
                  void syncWorkspace();
                }}
              >
                <Text style={styles.buttonLabel}>Retry</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close sync problems"
                style={styles.button}
                onPress={() => setListOpen(false)}
              >
                <Text style={styles.buttonLabel}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </SafeModal>
    </>
  );
}

/** Toast raised by a sync conflict; tapping opens the conflict copy. Positioned at the top of its parent (the editor area, below the title bar). */
export function SyncConflictToast({
  onOpen,
}: {
  onOpen: (entry: { uri: string; name: string }) => void;
}) {
  const styles = useStyles(makeStyles);
  const status = useMirrorStatus();
  const [shown, setShown] = useState<string | null>(null);
  const conflicts = status?.conflicts;

  useEffect(() => {
    if (conflicts?.length) {
      setShown(conflicts[0]);
    }
  }, [conflicts]);

  // Keyed on `shown`: a later sync that reports no conflicts must not cancel the dismissal.
  useEffect(() => {
    if (!shown) {
      return;
    }
    const timer = setTimeout(() => setShown(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  if (!shown || !status) {
    return null;
  }
  const root = status.posixRoot.replace(/\/+$/, '');
  const name = shown.split('/').pop() ?? shown;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Sync conflict. Open ${name}`}
      style={styles.toast}
      onPress={() => {
        setShown(null);
        onOpen({ uri: `${root}/${shown}`, name });
      }}
    >
      <Text style={styles.toastText} numberOfLines={2}>
        Changed outside BRcode. Your copy was saved as {name}. Tap to open.
      </Text>
    </Pressable>
  );
}

const makeStyles = ({ tokens }: Chrome) =>
  StyleSheet.create({
    item: { color: tokens.statusFg, fontSize: 12 },
    itemError: { fontWeight: '700' },
    scrim: {
      flex: 1,
      justifyContent: 'center',
      padding: 24,
    },
    card: { backgroundColor: tokens.card, borderRadius: 6, padding: 16, maxHeight: '80%' },
    title: { color: tokens.fg, fontSize: 16, fontWeight: '600', marginBottom: 8 },
    body: { color: tokens.fgDim, fontSize: 13 },
    list: { flexGrow: 0 },
    row: { paddingVertical: 6 },
    path: { color: tokens.fg, fontSize: 13, fontFamily: 'monospace' },
    actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
    button: { minHeight: 44, minWidth: 64, justifyContent: 'center', alignItems: 'center' },
    buttonLabel: { color: tokens.link, fontSize: 14, fontWeight: '600' },
    toast: {
      position: 'absolute',
      left: 12,
      right: 12,
      top: 8,
      elevation: 6,
      minHeight: 44,
      justifyContent: 'center',
      backgroundColor: tokens.toastBg,
      borderLeftWidth: 3,
      borderLeftColor: tokens.warn,
      borderRadius: 4,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    toastText: { color: tokens.fg, fontSize: 13 },
  });
