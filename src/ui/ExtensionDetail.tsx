/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useState} from 'react';
import {Image, Pressable, StyleSheet, Text, View} from 'react-native';
import type {MarketplaceDetail} from '../host/marketplace';
import {ExtensionName} from './ExtensionName';
import {showRequest, usePanels, type ExtensionRequest} from '../services/panels';

export const UNVERIFIED_LINE = 'Unverified publisher: the registry has not verified who publishes this extension.';
export const COMPAT_NOTICE =
  'Some extensions may not work on BRcode. Being able to install an extension does not mean it works here. Test it yourself before relying on it, and review what it does.';

type Block = {kind: 'h' | 'p' | 'li' | 'code' | 'img'; text: string; url?: string};

const IMG = /!\[([^\]]*)\]\(\s*([^)\s]+)[^)]*\)|<img\b[^>]*>/gi;

/**
 * README markdown to blocks for plain RN Text (no WebView, no JS): headings, paragraphs, list
 * items, fenced code, and images (markdown or <img>) as their own blocks so they load only on tap.
 * ponytail: inline emphasis and links render as plain text, tables as their raw lines.
 */
export function parseMarkdown(md: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  let code: string[] | null = null;
  const flush = () => {
    const text = inline(para.join(' '));
    if (text) {
      out.push({kind: 'p', text});
    }
    para = [];
  };
  for (const line of md.replace(/\r/g, '').split('\n')) {
    if (line.trimStart().startsWith('```')) {
      if (code) {
        out.push({kind: 'code', text: code.join('\n')});
        code = null;
      } else {
        flush();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    for (const m of line.matchAll(IMG)) {
      const url = m[2] ?? /\bsrc\s*=\s*["']([^"']+)/i.exec(m[0])?.[1];
      if (url) {
        flush();
        out.push({kind: 'img', text: m[1] ?? /\balt\s*=\s*["']([^"']*)/i.exec(m[0])?.[1] ?? '', url});
      }
    }
    const rest = line.replace(IMG, '');
    const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(rest);
    const li = /^\s*(?:[-*+]|\d+\.)\s+(.*)$/.exec(rest);
    if (h || li) {
      flush();
      out.push({kind: h ? 'h' : 'li', text: inline((h ?? li)![1])});
    } else if (!inline(rest)) {
      flush();
    } else {
      para.push(rest.trim());
    }
  }
  flush();
  return out;
}

function inline(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim();
}

function RemoteImage({alt, url}: {alt: string; url: string}): React.JSX.Element {
  const [on, setOn] = useState(false);
  return on ? (
    <Image source={{uri: url}} style={styles.img} resizeMode="contain" accessibilityLabel={alt || url} />
  ) : (
    <Pressable style={styles.imgSlot} accessibilityLabel={`Load image ${alt || url}`} onPress={() => setOn(true)}>
      <Text style={styles.muted}>Image: {alt || url} (tap to load)</Text>
    </Pressable>
  );
}

export function Markdown({text}: {text: string}): React.JSX.Element {
  return (
    <View testID="extension-readme">
      {parseMarkdown(text).map((b, i) =>
        b.kind === 'img' ? (
          <RemoteImage key={i} alt={b.text} url={b.url!} />
        ) : (
          <Text key={i} style={b.kind === 'h' ? styles.h : b.kind === 'code' ? styles.code : styles.p}>
            {b.kind === 'li' ? `• ${b.text}` : b.text}
          </Text>
        ),
      )}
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

const KIND_LABEL: Record<Exclude<ExtensionRequest['kind'], 'message'>, string> = {
  pick: 'Choose an option',
  text: 'Enter text',
  password: 'Enter a password',
  signin: 'Sign in',
};

function kindLabel(r: ExtensionRequest): string {
  return r.kind === 'message' ? (r.severity === 'error' ? 'Error' : 'Warning') : KIND_LABEL[r.kind];
}

export function hasRequests(extensionId: string, waiting: {request: ExtensionRequest}[]): boolean {
  return waiting.some(w => w.request.extensionId?.toLowerCase() === extensionId.toLowerCase());
}

/** Waiting requests of one extension, or of all when `extensionId` is omitted. */
export function AttentionCard({extensionId}: {extensionId?: string}): React.JSX.Element | null {
  const waiting = usePanels(s => s.waiting).filter(w => !extensionId || hasRequests(extensionId, [w]));
  if (waiting.length === 0) {
    return null;
  }
  return (
    <View testID="needs-attention" style={styles.attention}>
      <Text style={styles.title}>Needs your attention</Text>
      {waiting.map(w => (
        <View key={w.id} style={styles.attentionRow}>
          <Text style={styles.attentionText}>
            <ExtensionName>{w.request.extensionName}</ExtensionName>
            {'\n'}
            {kindLabel(w.request)}: {w.request.reason}
          </Text>
          <Pressable
            style={styles.respond}
            accessibilityLabel={`${w.request.kind === 'message' ? 'View' : 'Respond to'} ${w.request.extensionName}`}
            onPress={() => showRequest(w.id)}>
            <Text style={styles.actionText}>{w.request.kind === 'message' ? 'View' : 'Respond'}</Text>
          </Pressable>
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
      <AttentionCard extensionId={d.id} />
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
  attention: {backgroundColor: '#2d2d2d', borderRadius: 6, padding: 12, marginVertical: 8},
  attentionRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  attentionText: {color: '#eee', fontSize: 14, flex: 1},
  respond: {minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, backgroundColor: '#0e639c'},
  actionText: {color: '#fff', fontSize: 15},
  h: {color: '#eee', fontSize: 17, marginTop: 12},
  p: {color: '#ccc', fontSize: 14, marginTop: 6},
  code: {color: '#d4d4d4', fontFamily: 'monospace', fontSize: 13, backgroundColor: '#252526', padding: 6, marginTop: 6},
  img: {width: '100%', height: 160, marginTop: 6},
  imgSlot: {minHeight: 44, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: '#555', paddingHorizontal: 8, marginTop: 6},
});
