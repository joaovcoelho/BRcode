/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {MarketplaceDetail} from '../host/marketplace';
import {MarkdownView} from './MarkdownView';

export const UNVERIFIED_LINE = 'Unverified publisher: the registry has not verified who publishes this extension.';
export const COMPAT_NOTICE =
  'Some extensions may not work on BRcode. Being able to install an extension does not mean it works here. Test it yourself before relying on it, and review what it does.';

export function Markdown({text, height}: {text: string; height?: number}): React.JSX.Element {
  const [images, setImages] = useState(false);
  return (
    <View testID="extension-readme">
      {images ? null : (
        <Pressable style={styles.imgSlot} accessibilityLabel="Load images" onPress={() => setImages(true)}>
          <Text style={styles.muted}>Remote images are off (tap to load)</Text>
        </Pressable>
      )}
      <MarkdownView text={text} allowImages={images} height={height} />
    </View>
  );
}


export function formatCount(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n);
}

export function formatSize(bytes: number): string {
  return bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function VerifiedBadge({verified}: {verified: boolean}): React.JSX.Element | null {
  return verified ? (
    <Text testID="verified-badge" accessibilityLabel="Verified publisher" style={styles.badge}>
      Verified publisher
    </Text>
  ) : null;
}

export function ExtensionDetail(props: {
  detail: MarketplaceDetail;
  installedVersion?: string;
  updateTo?: string;
  /** An install or update of this id is in flight: Install/Update is disabled. */
  busy?: boolean;
  onBack: () => void;
  onInstall: () => void;
  onUninstall: () => void;
}): React.JSX.Element {
  const {detail: d, installedVersion} = props;
  const action = !installedVersion ? 'Install' : props.updateTo ? 'Update' : 'Uninstall';
  const busy = !!props.busy && action !== 'Uninstall';
  return (
    <View testID={`extension-detail-${d.id}`}>
      <Pressable style={styles.back} accessibilityLabel="Back to results" onPress={props.onBack}>
        <Text style={styles.link}>Back</Text>
      </Pressable>
      <Text style={styles.title}>
        {d.name} {d.version}
      </Text>
      <Text style={styles.muted}>
        {d.id} · {d.publisher}
      </Text>
      <VerifiedBadge verified={d.verified} />
      {d.verified ? null : (
        <Text testID="unverified-warning" style={styles.warn}>
          {UNVERIFIED_LINE}
        </Text>
      )}
      <Text style={styles.muted}>
        {d.license} · {formatCount(d.downloads)} downloads
      </Text>
      {installedVersion ? <Text style={styles.muted}>Installed: {installedVersion}</Text> : null}
      <Text style={styles.warn}>{COMPAT_NOTICE}</Text>
      <Pressable
        testID="extension-detail-action"
        style={[styles.action, busy ? styles.busy : null]}
        accessibilityLabel={`${action} ${d.id}`}
        disabled={busy}
        accessibilityState={{disabled: busy}}
        onPress={action === 'Uninstall' ? props.onUninstall : props.onInstall}>
        <Text style={styles.actionText}>
          {action !== 'Uninstall' && d.size ? `${action} (${formatSize(d.size)})` : action}
        </Text>
      </Pressable>
      <Markdown text={d.readme} />
    </View>
  );
}

const styles = StyleSheet.create({
  back: {minHeight: 44, justifyContent: 'center'},
  link: {color: '#3794ff', fontSize: 16},
  title: {color: '#eee', fontSize: 18},
  muted: {color: '#888', fontSize: 14},
  badge: {color: '#fff', backgroundColor: '#007acc', alignSelf: 'flex-start', paddingHorizontal: 6, marginVertical: 4},
  warn: {color: '#cca700', fontSize: 14, marginVertical: 4},
  action: {minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#0e639c', marginVertical: 8},
  busy: {opacity: 0.5},
  actionText: {color: '#fff', fontSize: 15},
  imgSlot: {minHeight: 44, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: '#555', paddingHorizontal: 8, marginTop: 6},
});
