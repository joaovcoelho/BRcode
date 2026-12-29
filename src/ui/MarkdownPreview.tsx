/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import {useEffect, useMemo, useRef, useState} from 'react';
import {Animated, Easing, StyleSheet, Text, View} from 'react-native';
import {WebView} from 'react-native-webview';
import {posixRootPath, toAbs} from '../core/files';
import {openExternal} from '../host/app';
import {read} from '../host/files';
import {chordFromNativeEvent} from '../host/keybindings';
import {isLightTheme, type ChromeTokens} from '../host/themes';
import {getWorkspaceIdentity, toFileUri} from '../host/workspace';
import {ASSET_BASE, EXTERNAL, RAW_NOTICE, SCRIPT_ASSET, STYLE_ASSET, literal, themeCss} from './MarkdownView';
import {Pressable} from './Pressable';
import {useChrome} from './shell/useChrome';
import {useEditorTabs, type GroupId, type Tab} from './useEditorTabs';
import {useReducedMotion} from './useReducedMotion';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

type Look = {tokens: ChromeTokens; fontPx: number; light: boolean};
type Doc = {text: string; file: string; root: string; scrollY: number};

// A wide table scrolls in its own box, as a code block does.
const PAGE_CSS = 'html{background:transparent}table{display:block;max-width:100%;overflow-x:auto}';

export function previewPage({text, file, root, scrollY}: Doc, {tokens, fontPx, light}: Look): string {
  const nonce = Math.random().toString(36).slice(2);
  const csp =
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; ` +
    // The page script drops a file: picture outside the opened folder.
    'img-src https: data: file:;';
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}"><link rel="stylesheet" nonce="${nonce}" href="${STYLE_ASSET}">` +
    `<style nonce="${nonce}">${themeCss(tokens, fontPx, tokens.fg)}${PAGE_CSS}</style></head>` +
    `<body class="${light ? 'vscode-light' : 'vscode-dark'}">` +
    `<script nonce="${nonce}" src="${SCRIPT_ASSET}"></script>` +
    `<script nonce="${nonce}">function show(t){if(typeof brcodePreview==="function"){brcodePreview(t,${literal(file)},${literal(root)});return}` +
    `var n=document.createElement("p"),r=document.createElement("pre");n.textContent=${literal(RAW_NOTICE)};r.textContent=t;document.body.replaceChildren(n,r)}` +
    `show(${literal(text)});function back(){scrollTo(0,${scrollY})}back();addEventListener("load",back);var w;` +
    `addEventListener("scroll",function(){clearTimeout(w);w=setTimeout(function(){window.ReactNativeWebView.postMessage(JSON.stringify({scrollY:scrollY}))},100)});` +
    `addEventListener("keydown",function(e){if(e.ctrlKey||e.metaKey){window.ReactNativeWebView.postMessage(JSON.stringify({key:e.key,ctrlKey:true,shiftKey:e.shiftKey,altKey:e.altKey}))}});` +
    `</script></body></html>`
  );
}

/** Where each open tab's preview was left, per group. A tab opened again is a new object, so it starts at the top. */
const places = new WeakMap<Tab, [number, number]>();

/** The text on screen: the unsaved buffer, else the file, read again with each `version`. Null until the first read ends. */
export function useLiveText(uri: string, version = 0): string | null {
  const unsaved = useEditorTabs(s => s.dirty[uri]?.text);
  const [text, setText] = useState<string | null>(unsaved ?? null);
  useEffect(() => {
    if (unsaved !== undefined) {
      setText(unsaved);
      return;
    }
    let live = true;
    read(uri).then(
      file => live && setText(file.text),
      () => live && setText(shown => shown ?? ''),
    );
    return () => {
      live = false;
    };
  }, [uri, unsaved, version]);
  return text;
}

type Props = {tab: Tab; group: GroupId; onOpenLink: (uri: string) => void; onChord?: (chord: string) => boolean};

/** A Markdown tab as a formatted page. Mount it with the tab's uri as key. */
export function MarkdownPreview({tab, group, onOpenLink, onChord}: Props) {
  const {tokens, z, themeId} = useChrome();
  const text = useLiveText(tab.uri);
  const web = useRef<{injectJavaScript: (js: string) => void; requestFocus?: () => void} | null>(null);
  const place = useRef(places.get(tab)?.[group] ?? 0);
  const drawn = useRef<string | null>(null);
  const [starts, setStarts] = useState(0);
  const fontPx = z(14);
  const ready = text !== null;
  const identity = getWorkspaceIdentity();
  // Only the look makes a new page: a new text is drawn in the page that is there, so the scroll place stays.
  const html = useMemo(() => {
    if (text === null) {
      return null;
    }
    drawn.current = text;
    return previewPage(
      {text, file: toAbs(toFileUri(tab.uri)), root: identity ? posixRootPath(identity) : '', scrollY: place.current},
      {tokens, fontPx, light: isLightTheme(themeId)},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [ready, tokens, fontPx, themeId, starts]);
  useEffect(() => {
    if (text !== null && text !== drawn.current) {
      drawn.current = text;
      web.current?.injectJavaScript(`show(${literal(text)});true;`);
    }
  }, [text]);
  return (
    <View testID={`markdown-preview-${group}`} style={[styles.fill, {backgroundColor: tokens.bg}]}>
      {html === null ? null : (
        <AnyWebView
          key={starts}
          ref={web}
          onRenderProcessGone={() => setStarts(n => n + 1)}
          testID="markdown-page"
          style={styles.page}
          originWhitelist={['file://*']}
          allowFileAccess
          mixedContentMode="never"
          javaScriptEnabled
          nestedScrollEnabled
          textZoom={100}
          source={{html, baseUrl: ASSET_BASE}}
          // Else a hardware key still types in the editor behind the page.
          onLoadEnd={() => web.current?.requestFocus?.()}
          onShouldStartLoadWithRequest={(req: {url: string}) => req.url === ASSET_BASE || req.url === 'about:blank'}
          onMessage={(e: {nativeEvent: {data: string}}) => {
            const message = JSON.parse(e.nativeEvent.data) as {scrollY?: number; link?: string; key?: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean};
            if (message.scrollY !== undefined) {
              place.current = message.scrollY;
              const both = places.get(tab) ?? [0, 0];
              both[group] = message.scrollY;
              places.set(tab, both);
            } else if (message.key) {
              onChord?.(chordFromNativeEvent(message));
            } else if (message.link && EXTERNAL.test(message.link)) {
              openExternal(message.link).catch(() => {});
            } else if (message.link?.startsWith('file:')) {
              onOpenLink(message.link);
            }
          }}
        />
      )}
    </View>
  );
}

/**
 * The button at the fixed end of a tab bar: it slides in over the tabs when `on` stops being null, and out again.
 * `inset` is the room the tabs leave for it. It says a word: touch has no hover to explain an icon.
 */
export function usePreviewButton(on: boolean | null, onPress: () => void) {
  const {tokens, zb} = useChrome();
  const still = useReducedMotion();
  const shown = on !== null;
  const [width, setWidth] = useState(0);
  const [slide] = useState(() => new Animated.Value(0));
  // On its way out it keeps its last word.
  const last = useRef(false);
  last.current = on ?? last.current;
  useEffect(() => {
    if (width) {
      Animated.timing(slide, {toValue: shown ? 1 : 0, duration: still.current ? 0 : 180, easing: Easing.out(Easing.cubic), useNativeDriver: true}).start();
    }
  }, [shown, width, slide, still]);
  const button = (
    <Animated.View
      onLayout={e => setWidth(Math.ceil(e.nativeEvent.layout.width))}
      pointerEvents={shown ? 'auto' : 'none'}
      importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
      style={[
        styles.slot,
        {backgroundColor: tokens.tabBar, opacity: width ? 1 : 0, transform: [{translateX: slide.interpolate({inputRange: [0, 1], outputRange: [width, 0]})}]},
      ]}
    >
      <Pressable
        onPress={onPress}
        hitSlop={{top: 4, bottom: 4}}
        accessibilityRole="button"
        accessibilityLabel={last.current ? 'Open Source File' : 'Open Preview'}
        style={styles.button}
      >
        <Text style={{color: tokens.link, fontSize: zb(13)}}>{last.current ? 'Source' : 'Preview'}</Text>
      </Pressable>
    </Animated.View>
  );
  return {inset: shown ? width : 0, button};
}

const styles = StyleSheet.create({
  slot: {position: 'absolute', top: 0, bottom: 0, right: 0},
  button: {flex: 1, minWidth: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12},
  fill: {flex: 1},
  page: {flex: 1, backgroundColor: 'transparent'},
});
