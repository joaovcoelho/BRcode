/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {Button} from './Button';
import {Icon} from './Icon';
import {Pressable} from './Pressable';
import type {MarketplaceDetail} from '../host/marketplace';
import {MarkdownView} from './MarkdownView';
import {ExtensionName} from './ExtensionName';
import {needsNative} from '../host/extensions';
import {NEEDS_NATIVE, PROBABLY_NATIVE} from '../host/nativeNotice';
import {answerRequest, cancelRequests, showRequest, usePanels, type ExtensionRequest} from '../services/panels';
import {useChrome, useStyles, useThemeTokens, type Chrome} from './shell/useChrome';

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

const SEVERITY = {
  info: {label: 'Message', icon: 'info', color: 'info'},
  warning: {label: 'Warning', icon: 'warning', color: 'warn'},
  error: {label: 'Error', icon: 'error', color: 'error'},
} as const;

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
  /** A message shows its own buttons, and a tap on it does nothing. */
  answerInPlace?: boolean;
}): React.JSX.Element | null {
  const styles = useStyles(makeStyles);
  const {tokens, z} = useChrome();
  const waiting = usePanels(s => s.waiting).filter(w => !extensionIds || extensionIds.some(id => hasRequests(id, [w])));
  if (waiting.length === 0) {
    return null;
  }
  return (
    <View testID={testID} style={styles.attention}>
      <Text style={styles.title}>{title}</Text>
      {waiting.map((w, index) => {
        const {kind, extensionName: name, reason, actions} = w.request;
        const message = kind === 'message';
        const severity = SEVERITY[message ? (w.request.severity ?? 'warning') : 'info'];
        const line = message ? reason : `${KIND_LABEL[kind]}: ${reason}`;
        const spoken = `${name}, ${message ? `${severity.label}: ${reason}` : line}`;
        const inPlace = answerInPlace && actions;
        const content = (
          <>
            <Icon name={severity.icon} size={z(16)} color={tokens[severity.color]} />
            <View style={styles.entryText}>
              <View accessible={!!inPlace} accessibilityLabel={inPlace ? spoken : undefined}>
                <ExtensionName style={styles.name}>{name}</ExtensionName>
                <Text style={styles.message}>{line}</Text>
              </View>
              {inPlace ? (
                <View style={styles.answers}>
                  {actions.map((action, i) => (
                    <Button
                      key={i}
                      label={action.title}
                      testID={`answer-${w.id}-${i}`}
                      fill={tokens.primaryBg}
                      accessibilityLabel={`${action.title}, ${name}`}
                      onPress={() => answerRequest(w.id, i)}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          </>
        );
        return (
          <View key={w.id} style={[styles.attentionRow, index > 0 && styles.divider]}>
            {inPlace ? (
              <View style={styles.entry}>{content}</View>
            ) : (
              <Pressable
                style={styles.entry}
                accessibilityRole="button"
                accessibilityLabel={`${message ? 'View' : 'Respond to'} ${spoken}`}
                onPress={() => showRequest(w.id)}>
                {content}
              </Pressable>
            )}
            <Pressable
              style={styles.clear}
              accessibilityRole="button"
              accessibilityLabel={`Clear Notification, ${name}`}
              onPress={() => cancelRequests(r => r === w.request)}>
              <Icon name="close" size={z(16)} />
            </Pressable>
          </View>
        );
      })}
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
  const tokens = useThemeTokens();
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
      <Text style={styles.warn}>{COMPAT_NOTICE}</Text>
      <Button
        label={busy ? 'Installing' : action !== 'Uninstall' && d.size ? `${action} (${formatSize(d.size)})` : action}
        testID="extension-detail-action"
        style={styles.action}
        fill={tokens.primaryBg}
        accessibilityLabel={`${busy ? 'Installing' : action} ${d.id}`}
        busy={busy}
        disabled={busy}
        onPress={action === 'Uninstall' ? props.onUninstall : props.onInstall}
      />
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
    action: {marginVertical: z(3)},
    attention: {backgroundColor: tokens.card, borderRadius: 6, paddingVertical: z(8), paddingLeft: z(12), paddingRight: z(4), marginVertical: z(8)},
    attentionRow: {flexDirection: 'row', alignItems: 'flex-start'},
    divider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: tokens.outline},
    entry: {flex: 1, minHeight: 48, flexDirection: 'row', gap: z(8), paddingVertical: z(6)},
    entryText: {flex: 1},
    name: {fontSize: z(14)},
    message: {color: tokens.fgSoft, fontSize: z(13)},
    answers: {flexDirection: 'row', flexWrap: 'wrap', columnGap: z(8)},
    clear: {width: 48, height: 48, alignItems: 'center', justifyContent: 'center'},
    imgSlot: {
      minHeight: tap,
      justifyContent: 'center',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: tokens.outline,
      paddingHorizontal: z(8),
      marginTop: z(6),
    },
  });
