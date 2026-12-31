/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import {useEffect, useState} from 'react';
import {AppState, StyleSheet, Text, View} from 'react-native';
import {Button} from './Button';
import {KEEP_AWAKE_SETTING, deviceCheck, openDeviceSetting, type DeviceIssue} from '../host/app';
import {storageGet, storageSet, updateConfiguration} from '../host/configuration';
import {CardModal} from './overlays/CardModal';
import {useStyles, useThemeTokens, type Chrome} from './shell/useChrome';

const HIDE_KEY = 'brcode.deviceCheck.hide';

function safeCheck(): DeviceIssue[] {
  try {
    return deviceCheck();
  } catch {
    return [];
  }
}

/** It opens by itself once per app start; closing a folder mounts the screen anew. */
let closedThisStart = false;

export function deviceCheckWillAutoOpen(issues: DeviceIssue[] = safeCheck()): boolean {
  return !closedThisStart && storageGet(HIDE_KEY, 'app') !== true && issues.some(i => i.blocking);
}

export const keepAwakeOnBattery = () => updateConfiguration(KEEP_AWAKE_SETTING, 'always', 'user');

/** Opens on launch only for blocking issues, unless hidden; `forceOpen` comes from the palette. */
export function DeviceCheck(props: {forceOpen: boolean; /** Another start card is up: do not open by itself yet. */ hold?: boolean; onClose: () => void}) {
  const styles = useStyles(makeStyles);
  const tokens = useThemeTokens();
  const [issues, setIssues] = useState<DeviceIssue[]>(() => safeCheck());
  const [auto, setAuto] = useState(() => deviceCheckWillAutoOpen(issues));
  // Re-check when the user comes back from a settings screen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => s === 'active' && setIssues(safeCheck()));
    return () => sub.remove();
  }, []);
  // Opened again: a setting may have changed since.
  useEffect(() => {
    if (props.forceOpen) {
      setIssues(safeCheck());
    }
  }, [props.forceOpen]);
  const close = () => {
    closedThisStart = true;
    setAuto(false);
    props.onClose();
  };
  return (
    <CardModal visible={(auto && !props.hold) || props.forceOpen} onClose={close} title="Device Check">
      {issues.length === 0 ? <Text style={styles.detail}>Everything is set.</Text> : null}
      {issues.map(issue => (
        <View key={issue.id} style={styles.item}>
          <Text style={styles.title}>{issue.title}</Text>
          <Text style={styles.detail}>{issue.detail}</Text>
          {issue.fix ? (
            <Button
              label="Open settings"
              style={styles.btn}
              accessibilityLabel={`Fix: ${issue.title}`}
              onPress={() => void openDeviceSetting(issue.fix!).catch(() => {})}
            />
          ) : null}
          {issue.action ? (
            <Button
              label="Keep awake on battery"
              style={styles.btn}
              onPress={() => void keepAwakeOnBattery().then(() => setIssues(safeCheck()), () => {})}
            />
          ) : null}
        </View>
      ))}
      <View style={styles.row}>
        <Button
          label="Don't show again"
          style={styles.btn}
          plain
          ink={tokens.fgDim}
          accessibilityLabel="Do not show Device Check again"
          onPress={() => {
            void storageSet(HIDE_KEY, true, 'app');
            close();
          }}
        />
        <Button label="Done" style={styles.btn} accessibilityLabel="Close Device Check" onPress={close} />
      </View>
    </CardModal>
  );
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    item: {marginBottom: 14},
    title: {color: tokens.fg, fontWeight: '600'},
    detail: {color: tokens.fgDim, marginTop: 4},
    row: {flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8},
    btn: {alignSelf: 'flex-start', marginTop: 3},
  });
