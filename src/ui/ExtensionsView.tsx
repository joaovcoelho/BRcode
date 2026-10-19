/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useEffect, useState} from 'react';
import {Alert, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {
  EXTENSION_CODE_WARNING,
  contributedViews,
  installExtension,
  listExtensions,
  pickVsix,
  setEnablement,
  subscribeExtensions,
  uninstallExtension,
  type ExtensionDTO,
} from '../host/extensions';

type Banner = {kind: 'progress' | 'error' | 'info'; text: string} | null;

/** The install-time warning for an extension with a `main` (TERMS.md section 4). */
export function confirmCode(ext: ExtensionDTO): Promise<boolean> {
  return new Promise(resolve =>
    Alert.alert(`Install ${ext.name}?`, EXTENSION_CODE_WARNING, [
      {text: 'Cancel', style: 'cancel', onPress: () => resolve(false)},
      {text: 'Install', onPress: () => resolve(true)},
    ], {cancelable: true, onDismiss: () => resolve(false)}),
  );
}

export function ExtensionsView(): React.JSX.Element {
  const [extensions, setExtensions] = useState<ExtensionDTO[]>(listExtensions);
  const [banner, setBanner] = useState<Banner>(null);

  useEffect(() => subscribeExtensions(() => setExtensions(listExtensions())), []);

  const run = async (progress: string, job: () => Promise<string>) => {
    setBanner({kind: 'progress', text: progress});
    try {
      setBanner({kind: 'info', text: await job()});
    } catch (err) {
      const code = (err as {code?: string}).code;
      setBanner(code === 'CANCELLED' || code === 'Cancelled' ? null : {kind: 'error', text: err instanceof Error ? err.message : String(err)});
    }
  };

  const install = () =>
    run('Installing extension', async () => {
      const ext = await installExtension(await pickVsix(), confirmCode);
      return `Installed ${ext.name} ${ext.version}`;
    });

  return (
    <ScrollView testID="activity-extensions" style={styles.box}>
      <Pressable testID="install-vsix" style={styles.row} onPress={install} accessibilityLabel="Install from VSIX">
        <Text style={styles.label}>Install from VSIX...</Text>
      </Pressable>
      {banner ? (
        <Text
          testID="extensions-banner"
          accessibilityLabel={banner.text}
          style={[styles.banner, banner.kind === 'error' ? styles.error : banner.kind === 'progress' ? styles.progress : null]}>
          {banner.text}
        </Text>
      ) : null}
      {extensions.length === 0 ? <Text style={styles.muted}>No extensions</Text> : null}
      {extensions.map(ext => {
        const enabled = ext.enablement === 'enabled';
        return (
          <View key={ext.id} testID={`extension-${ext.id}`} style={styles.item}>
            <Text style={styles.label}>
              {ext.name} {ext.version}
            </Text>
            <Text style={styles.muted}>
              {ext.id} · {ext.enablement}
            </Text>
            <View style={styles.actions}>
              <Pressable
                style={styles.action}
                accessibilityLabel={`${enabled ? 'Disable' : 'Enable'} ${ext.id}`}
                onPress={() =>
                  run(enabled ? 'Disabling' : 'Enabling', async () => {
                    await setEnablement(ext.id, enabled ? 'disabled' : 'enabled');
                    return `${enabled ? 'Disabled' : 'Enabled'} ${ext.name}`;
                  })
                }>
                <Text style={styles.actionText}>{enabled ? 'Disable' : 'Enable'}</Text>
              </Pressable>
              <Pressable
                style={styles.action}
                accessibilityLabel={`Uninstall ${ext.id}`}
                onPress={() =>
                  run('Uninstalling', async () => {
                    await uninstallExtension(ext.id);
                    return `Uninstalled ${ext.name}`;
                  })
                }>
                <Text style={styles.actionText}>Uninstall</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      {contributedViews().map(view => (
        <Text key={view.id} style={styles.muted}>
          {view.name}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  box: {flex: 1, paddingHorizontal: 16, paddingTop: 8},
  row: {minHeight: 44, justifyContent: 'center'},
  label: {color: '#eee', fontSize: 16},
  muted: {color: '#888', fontSize: 14},
  banner: {color: '#eee', backgroundColor: '#2d2d30', padding: 8, marginVertical: 4},
  progress: {backgroundColor: '#007acc'},
  error: {backgroundColor: '#5a1d1d'},
  item: {paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#333'},
  actions: {flexDirection: 'row', gap: 8, marginTop: 4},
  action: {minHeight: 44, minWidth: 88, justifyContent: 'center', alignItems: 'center', backgroundColor: '#3a3d41'},
  actionText: {color: '#eee', fontSize: 15},
});
