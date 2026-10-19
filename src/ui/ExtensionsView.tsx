/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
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
import {
  checkUpdates,
  getMarketplaceDetail,
  installFromMarketplace,
  marketplaceConsent,
  registryUrl,
  searchMarketplace,
  setMarketplaceConsent,
  subscribeConsent,
  type Consent,
  type MarketplaceDetail,
  type MarketplaceRow,
} from '../host/marketplace';
import { ExtensionDetail, UNVERIFIED_LINE, VerifiedBadge, formatCount } from './ExtensionDetail';

type Banner = { kind: 'progress' | 'error' | 'info'; text: string } | null;

/** The install-time warning for an extension with a `main` (TERMS.md section 4), plus a line for an unverified publisher. */
export function confirmCode(ext: ExtensionDTO, verified = true): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      `Install ${ext.name}?`,
      verified ? EXTENSION_CODE_WARNING : `${UNVERIFIED_LINE}\n\n${EXTENSION_CODE_WARNING}`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Install', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}

export function ExtensionsView(): React.JSX.Element {
  const [extensions, setExtensions] = useState<ExtensionDTO[]>(listExtensions);
  const [banner, setBanner] = useState<Banner>(null);
  const [tab, setTab] = useState<'installed' | 'marketplace'>('installed');
  const [consent, setConsent] = useState<Consent>(marketplaceConsent);
  const [updates, setUpdates] = useState<{ [id: string]: string }>({});
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MarketplaceRow[]>([]);
  const [detail, setDetail] = useState<MarketplaceDetail | null>(null);

  useEffect(() => subscribeExtensions(() => setExtensions(listExtensions())), []);
  // The palette commands change consent while the view is open.
  useEffect(() => subscribeConsent(() => setConsent(marketplaceConsent())), []);
  // T4: the update check runs only here, when the view opens (or consent was just granted).
  useEffect(() => {
    if (consent === 'allow') {
      checkUpdates(listExtensions()).then(setUpdates, () => {});
    }
  }, [consent]);

  const run = async (progress: string, job: () => Promise<string>) => {
    setBanner({ kind: 'progress', text: progress });
    try {
      setBanner({ kind: 'info', text: await job() });
    } catch (err) {
      const code = (err as { code?: string }).code;
      setBanner(
        code === 'CANCELLED' || code === 'Cancelled'
          ? null
          : { kind: 'error', text: err instanceof Error ? err.message : String(err) },
      );
    }
  };

  const install = () =>
    run('Installing extension', async () => {
      const ext = await installExtension(await pickVsix(), confirmCode);
      return `Installed ${ext.name} ${ext.version}`;
    });

  const decide = async (value: 'allow' | 'deny') => {
    await setMarketplaceConsent(value);
    setConsent(value);
    setTab(value === 'deny' ? 'installed' : 'marketplace');
  };

  const search = () =>
    run('Searching', async () => {
      const rows = await searchMarketplace(query.trim());
      setResults(rows);
      return `${rows.length} results`;
    });

  const open = (id: string) =>
    run(`Loading ${id}`, async () => {
      setDetail(await getMarketplaceDetail(id));
      return '';
    });

  const installMarket = (id: string) =>
    run(`Downloading ${id}`, async () => {
      const ext = await installFromMarketplace(id, confirmCode);
      setUpdates(({ [id]: _done, ...rest }) => rest);
      return `Installed ${ext.name} ${ext.version}`;
    });

  const uninstall = (ext: ExtensionDTO) =>
    run('Uninstalling', async () => {
      await uninstallExtension(ext.id);
      return `Uninstalled ${ext.name}`;
    });

  const tabButton = (id: 'installed' | 'marketplace', label: string) => (
    <Pressable
      key={id}
      style={[styles.tab, tab === id ? styles.tabOn : null]}
      accessibilityLabel={`${label} tab`}
      accessibilityState={{ selected: tab === id }}
      onPress={() => setTab(id)}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );

  const installedOf = (id: string) =>
    extensions.find((e) => e.id.toLowerCase() === id.toLowerCase());

  return (
    <ScrollView testID="activity-extensions" style={styles.box} keyboardShouldPersistTaps="handled">
      <View style={styles.tabs}>
        {tabButton('installed', 'Installed')}
        {consent === 'deny' ? null : tabButton('marketplace', 'Marketplace')}
      </View>
      {banner && banner.text ? (
        <Text
          testID="extensions-banner"
          accessibilityLabel={banner.text}
          style={[
            styles.banner,
            banner.kind === 'error'
              ? styles.error
              : banner.kind === 'progress'
              ? styles.progress
              : null,
          ]}
        >
          {banner.text}
        </Text>
      ) : null}
      {tab === 'marketplace' && consent !== 'deny' ? (
        consent !== 'allow' ? (
          <View testID="marketplace-consent">
            <Text style={styles.label}>Connect to {registryUrl()}?</Text>
            <Text style={styles.muted}>
              BRcode works offline. Searching and installing extensions connects to this registry,
              only while you use this tab; installed extensions are checked for updates when this
              view opens. Asked once; change it later with the brcode.network.marketplace setting.
            </Text>
            <View style={styles.actions}>
              <Pressable
                style={styles.action}
                accessibilityLabel="Allow marketplace network access"
                onPress={() => decide('allow')}
              >
                <Text style={styles.actionText}>Allow</Text>
              </Pressable>
              <Pressable
                style={styles.action}
                accessibilityLabel="Stay offline"
                onPress={() => decide('deny')}
              >
                <Text style={styles.actionText}>Stay offline</Text>
              </Pressable>
            </View>
          </View>
        ) : detail ? (
          <ExtensionDetail
            detail={detail}
            installedVersion={installedOf(detail.id)?.version}
            updateTo={updates[installedOf(detail.id)?.id ?? '']}
            onBack={() => setDetail(null)}
            onInstall={() => installMarket(detail.id)}
            onUninstall={() => uninstall(installedOf(detail.id)!)}
          />
        ) : (
          <View>
            <TextInput
              testID="marketplace-search"
              style={styles.input}
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={search}
              placeholder="Search Open VSX"
              placeholderTextColor="#888"
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {results.map((row) => (
              <Pressable
                key={row.id}
                testID={`market-${row.id}`}
                style={styles.item}
                accessibilityLabel={`Open ${row.id}`}
                onPress={() => open(row.id)}
              >
                <View style={styles.rowHead}>
                  {row.iconUrl ? <Image source={{ uri: row.iconUrl }} style={styles.icon} /> : null}
                  <Text style={styles.label}>
                    {row.name} {row.version}
                  </Text>
                </View>
                <Text style={styles.muted}>
                  {row.publisher} · {formatCount(row.downloads)} downloads
                </Text>
                <VerifiedBadge verified={row.verified} />
              </Pressable>
            ))}
          </View>
        )
      ) : (
        <View>
          <Pressable
            testID="install-vsix"
            style={styles.row}
            onPress={install}
            accessibilityLabel="Install from VSIX"
          >
            <Text style={styles.label}>Install from VSIX...</Text>
          </Pressable>
          {consent === 'deny' ? (
            <Pressable
              style={styles.row}
              accessibilityLabel="Allow online search"
              onPress={() => decide('allow')}
            >
              <Text style={styles.link}>Allow online search (Open VSX)</Text>
            </Pressable>
          ) : null}
          {extensions.length === 0 ? <Text style={styles.muted}>No extensions</Text> : null}
          {extensions.map((ext) => {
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
                  {updates[ext.id] ? (
                    <Pressable
                      style={styles.action}
                      accessibilityLabel={`Update ${ext.id} to ${updates[ext.id]}`}
                      onPress={() => installMarket(ext.id)}
                    >
                      <Text style={styles.actionText}>Update</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    style={styles.action}
                    accessibilityLabel={`${enabled ? 'Disable' : 'Enable'} ${ext.id}`}
                    onPress={() =>
                      run(enabled ? 'Disabling' : 'Enabling', async () => {
                        await setEnablement(ext.id, enabled ? 'disabled' : 'enabled');
                        return `${enabled ? 'Disabled' : 'Enabled'} ${ext.name}`;
                      })
                    }
                  >
                    <Text style={styles.actionText}>{enabled ? 'Disable' : 'Enable'}</Text>
                  </Pressable>
                  <Pressable
                    style={styles.action}
                    accessibilityLabel={`Uninstall ${ext.id}`}
                    onPress={() => uninstall(ext)}
                  >
                    <Text style={styles.actionText}>Uninstall</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
          {contributedViews().map((view) => (
            <Text key={view.id} style={styles.muted}>
              {view.name}
            </Text>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, paddingHorizontal: 16, paddingTop: 8 },
  row: { minHeight: 44, justifyContent: 'center' },
  label: { color: '#eee', fontSize: 16 },
  muted: { color: '#888', fontSize: 14 },
  banner: { color: '#eee', backgroundColor: '#2d2d30', padding: 8, marginVertical: 4 },
  progress: { backgroundColor: '#007acc' },
  error: { backgroundColor: '#5a1d1d' },
  item: {
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#333',
  },
  actions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  action: {
    minHeight: 44,
    minWidth: 88,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#3a3d41',
  },
  actionText: { color: '#eee', fontSize: 15 },
  link: { color: '#3794ff', fontSize: 16 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  tab: {
    minHeight: 44,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabOn: { borderBottomColor: '#007acc' },
  input: {
    minHeight: 44,
    color: '#eee',
    backgroundColor: '#3c3c3c',
    paddingHorizontal: 8,
    fontSize: 16,
    marginVertical: 4,
  },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 32, height: 32 },
});
