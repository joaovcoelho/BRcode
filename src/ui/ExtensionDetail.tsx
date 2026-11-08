/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

import React, {useState} from 'react';
import {Image, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {marked} from '../../vendor/vscode/src/vs/base/common/marked/marked';
import {openExternal} from '../host/app';
import type {MarketplaceDetail} from '../host/marketplace';

export const UNVERIFIED_LINE = 'Unverified publisher: the registry has not verified who publishes this extension.';
export const COMPAT_NOTICE =
  'Some extensions may not work on BRcode. Being able to install an extension does not mean it works here. Test it yourself before relying on it, and review what it does.';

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

// marked's token union has no usable common shape; the token kinds are handled by `type` below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tok = Record<string, any>;

const IMG_TAG = /<img\b[^>]*>/gi;
const SAFE_LINK = /^(https?:|mailto:)/i;
const HEADING_SIZE = [22, 20, 18, 16, 15, 14];

const decode = (s: string): string =>
  s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e: string) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'"})[e]!);

const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)`, 'i').exec(tag)?.[1];

/** Images in a token tree (markdown or <img>), found so they load only on tap. */
function imagesOf(tokens: Tok[]): {alt: string; url: string}[] {
  return tokens.flatMap(t => {
    if (t.type === 'image') {
      return [{alt: t.text, url: t.href}];
    }
    if (t.type === 'html') {
      return [...t.raw.matchAll(IMG_TAG)].flatMap(m => {
        const url = attr(m[0], 'src');
        return url ? [{alt: attr(m[0], 'alt') ?? '', url}] : [];
      });
    }
    return t.tokens ? imagesOf(t.tokens) : [];
  });
}

function inline(tokens: Tok[], onLink: (url: string) => void): React.ReactNode[] {
  return tokens.map((t, i) => {
    const kids = () => inline(t.tokens ?? [], onLink);
    switch (t.type) {
      case 'image':
        return null;
      case 'html':
        return <Text key={i}>{t.raw.replace(IMG_TAG, '')}</Text>;
      case 'strong':
        return <Text key={i} style={styles.bold}>{kids()}</Text>;
      case 'em':
        return <Text key={i} style={styles.italic}>{kids()}</Text>;
      case 'del':
        return <Text key={i} style={styles.strike}>{kids()}</Text>;
      case 'codespan':
        return <Text key={i} style={styles.codespan}>{decode(t.text)}</Text>;
      case 'br':
        return '\n';
      case 'link':
        return SAFE_LINK.test(t.href) ? (
          <Text key={i} style={styles.mdLink} accessibilityLabel={`Open link ${t.href}`} onPress={() => onLink(t.href)}>
            {kids()}
          </Text>
        ) : (
          <Text key={i}>{kids()}</Text>
        );
      default:
        return t.tokens ? <Text key={i}>{kids()}</Text> : <Text key={i}>{decode(t.text ?? t.raw)}</Text>;
    }
  });
}

function InlineBlock({tokens, style, onLink}: {tokens: Tok[]; style: object; onLink: (url: string) => void}) {
  return (
    <>
      <Text style={style}>{inline(tokens, onLink)}</Text>
      {imagesOf(tokens).map((im, i) => (
        <RemoteImage key={i} alt={im.alt} url={im.url} />
      ))}
    </>
  );
}

function Blocks({tokens, onLink}: {tokens: Tok[]; onLink: (url: string) => void}): React.JSX.Element {
  return (
    <>
      {tokens.map((t, i) => {
        switch (t.type) {
          case 'heading':
            return <InlineBlock key={i} tokens={t.tokens} style={[styles.h, {fontSize: HEADING_SIZE[t.depth - 1]}]} onLink={onLink} />;
          case 'paragraph':
          case 'text':
            return <InlineBlock key={i} tokens={t.tokens ?? [t]} style={styles.p} onLink={onLink} />;
          case 'html':
            return <InlineBlock key={i} tokens={[t]} style={styles.p} onLink={onLink} />;
          case 'blockquote':
            return (
              <View key={i} style={styles.quote}>
                <Blocks tokens={t.tokens} onLink={onLink} />
              </View>
            );
          case 'list':
            return (
              <View key={i} style={styles.list}>
                {t.items.map((item: Tok, n: number) => (
                  <View key={n} style={styles.item}>
                    <Text style={styles.p}>{t.ordered ? `${(t.start || 1) + n}.` : '•'}</Text>
                    <View style={styles.itemBody}>
                      <Blocks tokens={item.tokens} onLink={onLink} />
                    </View>
                  </View>
                ))}
              </View>
            );
          case 'code':
            return (
              <ScrollView key={i} horizontal style={styles.codeBox}>
                <Text style={styles.code}>{t.text}</Text>
              </ScrollView>
            );
          case 'hr':
            return <View key={i} style={styles.hr} />;
          case 'table':
            return (
              <ScrollView key={i} horizontal>
                <View>
                  {[t.header, ...t.rows].map((cells: Tok[], r: number) => (
                    <View key={r} style={styles.tableRow}>
                      {cells.map((c, n) => (
                        <Text key={n} style={[styles.p, styles.cell, c.header ? styles.bold : null]}>
                          {inline(c.tokens, onLink)}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          default:
            return null;
        }
      })}
    </>
  );
}

export function Markdown({text}: {text: string}): React.JSX.Element {
  return (
    <View testID="extension-readme">
      <Blocks tokens={marked.lexer(text)} onLink={url => openExternal(url).catch(() => {})} />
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
  h: {color: '#eee', marginTop: 12, fontWeight: 'bold'},
  mdLink: {color: '#3794ff', textDecorationLine: 'underline'},
  bold: {fontWeight: 'bold'},
  italic: {fontStyle: 'italic'},
  strike: {textDecorationLine: 'line-through'},
  codespan: {fontFamily: 'monospace', backgroundColor: '#252526'},
  quote: {borderLeftWidth: 3, borderLeftColor: '#555', paddingLeft: 8, marginTop: 6},
  list: {marginTop: 4, marginLeft: 8},
  item: {flexDirection: 'row', gap: 6},
  itemBody: {flex: 1},
  codeBox: {backgroundColor: '#252526', marginTop: 6},
  hr: {height: StyleSheet.hairlineWidth, backgroundColor: '#555', marginVertical: 8},
  tableRow: {flexDirection: 'row'},
  cell: {width: 120, marginRight: 8},
  p: {color: '#ccc', fontSize: 14, marginTop: 6},
  code: {color: '#d4d4d4', fontFamily: 'monospace', fontSize: 13, padding: 6},
  img: {width: '100%', height: 160, marginTop: 6},
  imgSlot: {minHeight: 44, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: '#555', paddingHorizontal: 8, marginTop: 6},
});
