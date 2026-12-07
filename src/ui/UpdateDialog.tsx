/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useState} from 'react';
import {ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Pressable} from './Pressable';
import {openExternal} from '../host/app';
import {BRCODE_VERSION} from '../host/version';
import {startUpdate, useUpdateStore, type UpdateInfo} from '../host/updates';
import {Markdown} from './ExtensionDetail';
import {CardModal} from './overlays/CardModal';
import {useStyles, type Chrome} from './shell/useChrome';

const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.brcode.app';

const ERRORS: Record<string, string> = {
  CHECKSUM: 'The download is damaged. Try again.',
  SIGNATURE: 'The download is not signed by BRcode. It was not installed.',
  PERMISSION: 'Allow BRcode to install apps, then tap Update again.',
  BUSY: 'An update is already running.',
  ABORTED: 'The update was cancelled.',
  UNCONFIRMED: 'Install not confirmed. Tap Update to try again.',
  INSTALL_FAILED: 'Android could not install the update.',
};

function Available({update}: {update: UpdateInfo}) {
  const styles = useStyles(makeStyles);
  const [status, setStatus] = useState('');
  const [running, setRunning] = useState(false);
  const {height} = useWindowDimensions();
  const install = () => {
    setRunning(true);
    setStatus('Downloading...');
    startUpdate(update.asset!)
      .then(() => setStatus(''))
      .catch((err: {code?: string}) => setStatus(ERRORS[err?.code ?? ''] ?? 'Update failed.'))
      .finally(() => setRunning(false));
  };
  const action =
    update.flavor === 'PLAY' ? (
      <Pressable
        style={styles.btn}
        accessibilityRole="link"
        accessibilityLabel="Open Play Store"
        onPress={() => void openExternal(PLAY_URL).catch(() => {})}>
        <Text style={styles.btnText}>Open Play Store</Text>
      </Pressable>
    ) : update.asset ? (
      <Pressable
        style={[styles.btn, running && styles.btnOff]}
        accessibilityRole="button"
        accessibilityLabel="Update BRcode"
        disabled={running}
        onPress={install}>
        <Text style={styles.btnText}>Update</Text>
      </Pressable>
    ) : null;
  return (
    <>
      <View style={styles.header}>
        <View style={styles.versions}>
          <Text style={styles.current}>{`Current: v${update.current}`}</Text>
          <Text style={styles.next}>{`New \u2192 v${update.version}`}</Text>
        </View>
        {action}
      </View>
      {update.flavor !== 'PLAY' && !update.asset ? <Text style={styles.line}>{`No download for this device (${update.abi})`}</Text> : null}
      {status ? <Text style={styles.line}>{status}</Text> : null}
      <Text style={styles.section}>What's new</Text>
      <ScrollView style={[styles.notes, {height: height * 0.62}]} contentContainerStyle={styles.notesBody} nestedScrollEnabled>
        <Markdown text={update.body} />
      </ScrollView>
    </>
  );
}

/** `autoReady` holds back the startup card until no other launch card is open. */
export function UpdateDialog({autoReady}: {autoReady: boolean}) {
  const styles = useStyles(makeStyles);
  const {result, manual} = useUpdateStore();
  const close = () => useUpdateStore.setState({result: null});
  const visible = result !== null && (manual || autoReady);
  return (
    <CardModal
      themed
      visible={visible}
      onClose={close}
      scroll={result?.kind !== 'available'}
      title={result?.kind === 'available' ? 'There is a new version of BRcode' : 'Check for updates'}>
      {result?.kind === 'available' ? <Available update={result.update} /> : null}
      {result?.kind === 'current' ? <Text style={styles.line}>{`BRcode is up to date (v${BRCODE_VERSION}).`}</Text> : null}
      {result?.kind === 'failed' ? <Text style={styles.line}>Could not check for updates. Try again later.</Text> : null}
      <View style={styles.row}>
        <Pressable style={styles.later} accessibilityRole="button" accessibilityLabel="Later" onPress={close}>
          <Text style={styles.laterText}>{result?.kind === 'available' ? 'Later' : 'Close'}</Text>
        </Pressable>
      </View>
    </CardModal>
  );
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    line: {color: tokens.fgDim, marginTop: 4},
    header: {flexDirection: 'row', alignItems: 'center'},
    versions: {flex: 1},
    current: {color: tokens.extName},
    next: {color: tokens.added, fontWeight: '600', marginTop: 2},
    notesBody: {padding: 12},
    section: {color: tokens.fg, fontWeight: '600', marginTop: 12},
    notes: {marginTop: 6, backgroundColor: tokens.bg, borderRadius: 6},
    row: {flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8},
    btn: {
      minHeight: 44,
      paddingHorizontal: 20,
      justifyContent: 'center',
      backgroundColor: tokens.primaryBg,
      borderRadius: 22,
      marginLeft: 12,
    },
    btnOff: {opacity: 0.5},
    btnText: {color: tokens.buttonFg, fontWeight: '600'},
    later: {minHeight: 44, paddingHorizontal: 14, justifyContent: 'center'},
    laterText: {color: tokens.fgDim},
  });
