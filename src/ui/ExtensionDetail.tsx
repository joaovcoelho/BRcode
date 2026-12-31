/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Pressable} from './Pressable';
import type {MarketplaceDetail} from '../host/marketplace';
import {MarkdownView} from './MarkdownView';
import {ExtensionName} from './ExtensionName';
import {ANTIGRAVITY_ID, needsNative} from '../host/extensions';
import {ANTIGRAVITY_APP, GET_ANTIGRAVITY, getAntigravityApp, NEEDS_NATIVE, PROBABLY_NATIVE} from '../host/nativeNotice';
import {answerRequest, showRequest, usePanels, type ExtensionRequest} from '../services/panels';
import {useStyles, type Chrome} from './shell/useChrome';

export const UNVERIFIED_LINE = 'Unverified publisher: the registry has not verified who publishes this extension.';
export const COMPAT_NOTICE =
  'Some extensions may not work on BRcode. Being able to install an extension does not mean it works here. Test it yourself before relying on it, and review what it does.';

export function Markdown({text, height}: {text: string; height?: number}): React.JSX.Element {
  const [images, setImages] = useState(false);
  const styles = useStyles(makeStyles);
  return (
    <View testID="extension-readme">
      {images ? null : (
        <Pressable style={styles.imgSlot} accessibilityRole="button" accessibilityLabel="Load images" onPress={() => setImages(true)}>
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
  const styles = useStyles(makeStyles);
  return verified ? (
    <Text testID="verified-badge" accessibilityLabel="Verified publisher" style={styles.badge}>
      Verified publisher
    </Text>
  ) : null;
}

const KIND_LABEL: Record<Exclude<ExtensionRequest['kind'], 'message'>, string> = {
  pick: 'Choose an option',
  text: 'Enter text',
  password: 'Enter a password',
  signin: 'Sign in',
};

const MESSAGE_LABEL = {info: 'Message', warning: 'Warning', error: 'Error'};

function kindLabel(r: ExtensionRequest): string {
  return r.kind === 'message' ? MESSAGE_LABEL[r.severity ?? 'warning'] : KIND_LABEL[r.kind];
}

export function hasRequests(extensionId: string, waiting: {request: ExtensionRequest}[]): boolean {
  return waiting.some(w => w.request.extensionId?.toLowerCase() === extensionId.toLowerCase());
}

/** Waiting requests of one extension, of the `extensionIds`, or of all when neither is given. */
export function AttentionCard({
  extensionId,
  extensionIds = extensionId ? [extensionId] : undefined,
  title = 'Needs your attention',
  testID = 'needs-attention',
  answerInPlace = false,
}: {
  extensionId?: string;
  extensionIds?: string[];
  title?: string;
  testID?: string;
  /** A message shows its own buttons instead of View. */
  answerInPlace?: boolean;
}): React.JSX.Element | null {
  const styles = useStyles(makeStyles);
  const waiting = usePanels(s => s.waiting).filter(w => !extensionIds || extensionIds.some(id => hasRequests(id, [w])));
  if (waiting.length === 0) {
    return null;
  }
  return (
    <View testID={testID} style={styles.attention}>
      <Text style={styles.title}>{title}</Text>
      {waiting.map(w => (
        <View key={w.id} style={styles.attentionRow}>
          <Text style={styles.attentionText}>
            <ExtensionName>{w.request.extensionName}</ExtensionName>
            {'\n'}
            {kindLabel(w.request)}: {w.request.reason}
          </Text>
          {answerInPlace && w.request.actions ? (
            w.request.actions.map((action, i) => (
              <Pressable
                key={i}
                testID={`answer-${w.id}-${i}`}
                style={styles.respond}
                accessibilityRole="button"
                accessibilityLabel={`${action.title}, ${w.request.extensionName}`}
                onPress={() => answerRequest(w.id, i)}>
                <Text style={styles.actionText}>{action.title}</Text>
              </Pressable>
            ))
          ) : (
            <Pressable
              style={styles.respond}
              accessibilityRole="button"
              accessibilityLabel={`${w.request.kind === 'message' ? 'View' : 'Respond to'} ${w.request.extensionName}`}
              onPress={() => showRequest(w.id)}>
              <Text style={styles.actionText}>{w.request.kind === 'message' ? 'View' : 'Respond'}</Text>
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
}

export function ExtensionDetail(props: {
  detail: MarketplaceDetail;
  installedVersion?: string;
  updateTo?: string;
  /** An install or update of this id is in flight: Install/Update is disabled. */
  busy?: boolean;
  /** Installed but not from the registry: no publisher check, license or download count. */
  local?: boolean;
  onBack: () => void;
  onInstall: () => void;
  onUninstall: () => void;
}): React.JSX.Element {
  const {detail: d, installedVersion} = props;
  const styles = useStyles(makeStyles);
  const action = !installedVersion ? 'Install' : props.updateTo ? 'Update' : 'Uninstall';
  const busy = !!props.busy && action !== 'Uninstall';
  // Once installed, the package has had the final word: no "Probably".
  const native = needsNative(d.id) ? NEEDS_NATIVE : !installedVersion && d.platformOnly ? PROBABLY_NATIVE : undefined;
  return (
    <View testID={`extension-detail-${d.id}`}>
      <Pressable style={styles.back} accessibilityRole="button" accessibilityLabel="Back to results" onPress={props.onBack}>
        <Text style={styles.link}>Back</Text>
      </Pressable>
      <AttentionCard extensionId={d.id} />
      <Text style={styles.title}>
        {d.name} {d.version}
      </Text>
      <Text style={styles.muted}>
        {d.id} · {d.publisher}
      </Text>
      {d.description ? <Text style={styles.muted}>{d.description}</Text> : null}
      {props.local ? null : (
        <>
          <VerifiedBadge verified={d.verified} />
          {d.verified ? null : (
            <Text testID="unverified-warning" style={styles.warn}>
              {UNVERIFIED_LINE}
            </Text>
          )}
          <Text style={styles.muted}>
            {d.license} · {formatCount(d.downloads)} downloads
          </Text>
        </>
      )}
      {installedVersion ? <Text style={styles.muted}>Installed: {installedVersion}</Text> : null}
      {native ? (
        <Text testID="native-mark" style={styles.warn}>
          {native}
        </Text>
      ) : null}
      {native && d.id.toLowerCase() === ANTIGRAVITY_ID ? (
        <>
          <Text style={styles.muted}>{ANTIGRAVITY_APP}</Text>
          <Pressable
            style={styles.getApp}
            accessibilityRole="button"
            accessibilityLabel={GET_ANTIGRAVITY}
            onPress={() => void getAntigravityApp()}>
            <Text style={styles.actionText}>{GET_ANTIGRAVITY}</Text>
          </Pressable>
        </>
      ) : null}
      <Text style={styles.warn}>{COMPAT_NOTICE}</Text>
      <Pressable
        testID="extension-detail-action"
        style={[styles.action, busy ? styles.busy : null]}
        accessibilityRole="button"
        accessibilityLabel={`${busy ? 'Installing' : action} ${d.id}`}
        disabled={busy}
        accessibilityState={{disabled: busy}}
        onPress={action === 'Uninstall' ? props.onUninstall : props.onInstall}>
        <Text style={styles.actionText}>
          {busy ? 'Installing' : action !== 'Uninstall' && d.size ? `${action} (${formatSize(d.size)})` : action}
        </Text>
      </Pressable>
      <Markdown text={d.readme} />
    </View>
  );
}

const makeStyles = ({tokens, z, tap}: Chrome) =>
  StyleSheet.create({
    back: {minHeight: tap, justifyContent: 'center'},
    link: {color: tokens.link, fontSize: z(16)},
    title: {color: tokens.fgSoft, fontSize: z(18)},
    muted: {color: tokens.fgMuted, fontSize: z(14)},
    badge: {
      color: tokens.badgeFg,
      backgroundColor: tokens.badgeBg,
      alignSelf: 'flex-start',
      paddingHorizontal: z(6),
      marginVertical: z(4),
      fontSize: z(14),
    },
    warn: {color: tokens.warn, fontSize: z(14), marginVertical: z(4)},
    action: {minHeight: tap, justifyContent: 'center', alignItems: 'center', backgroundColor: tokens.primaryBg, marginVertical: z(8)},
    busy: {opacity: 0.5},
    getApp: {minHeight: Math.max(48, tap), justifyContent: 'center', alignItems: 'center', backgroundColor: tokens.primaryBg, marginVertical: z(4)},
    attention: {backgroundColor: tokens.card, borderRadius: 6, padding: z(12), marginVertical: z(8)},
    attentionRow: {flexDirection: 'row', alignItems: 'center', gap: z(8)},
    attentionText: {color: tokens.fgSoft, fontSize: z(14), flex: 1},
    respond: {minHeight: Math.max(48, tap), justifyContent: 'center', paddingHorizontal: z(16), backgroundColor: tokens.primaryBg},
    actionText: {color: tokens.buttonFg, fontSize: z(15)},
    imgSlot: {
      minHeight: tap,
      justifyContent: 'center',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.outline,
      paddingHorizontal: z(8),
      marginTop: z(6),
    },
  });
