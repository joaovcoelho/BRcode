/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useEffect, useRef, useState} from 'react';
import {StyleSheet} from 'react-native';
import {WebView} from 'react-native-webview';
import NativeBRCoreApp from '../../specs/NativeBRCoreApp';
import {openExternal} from '../host/app';
import {
  getExtWebview,
  postToExtWebview,
  subscribeExtWebviews,
  subscribeWebviewMessages,
  webviewRoots,
} from '../host/extWebviews';
import type {WebviewDTO} from '../host/webview';
import {postMessage} from '../host/webview';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

// The --vscode-* variables, body classes and default styles a desktop webview gets.
// ponytail: fixed Dark Modern values (BRcode ships dark themes only); derive from the theme when light ones land.
const THEME_VARS: {[name: string]: string} = {
  'font-family': 'system-ui, sans-serif',
  'font-size': '13px',
  'font-weight': 'normal',
  'editor-font-family': 'monospace',
  'editor-font-size': '14px',
  foreground: '#cccccc',
  descriptionForeground: '#9d9d9d',
  errorForeground: '#f85149',
  focusBorder: '#0078d4',
  'editor-background': '#1e1e1e',
  'editor-foreground': '#cccccc',
  'sideBar-background': '#252526',
  'panel-background': '#1e1e1e',
  'button-background': '#0078d4',
  'button-foreground': '#ffffff',
  'button-hoverBackground': '#026ec1',
  'button-secondaryBackground': '#313131',
  'button-secondaryForeground': '#cccccc',
  'input-background': '#313131',
  'input-foreground': '#cccccc',
  'input-border': '#3c3c3c',
  'input-placeholderForeground': '#989898',
  'dropdown-background': '#313131',
  'dropdown-foreground': '#cccccc',
  'textLink-foreground': '#4daafc',
  'textLink-activeForeground': '#4daafc',
  'textCodeBlock-background': '#2b2b2b',
  'badge-background': '#616161',
  'badge-foreground': '#f8f8f8',
  'widget-border': '#313131',
  'editorWidget-background': '#202020',
  'list-hoverBackground': '#2a2d2e',
  'list-activeSelectionBackground': '#04395e',
  'scrollbarSlider-background': '#79797966',
};
const THEME_CSS = Object.entries(THEME_VARS)
  .map(([name, value]) => `--vscode-${name}:${value}`)
  .join(';');
const DEFAULT_CSS =
  'body{background:transparent;color:var(--vscode-foreground);font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);margin:0;padding:0 20px}a{color:var(--vscode-textLink-foreground)}';

// The VS Code webview API; ponytail: getState/setState live only while the page lives.
const VSCODE_API =
  'try{delete window.RTCPeerConnection;delete window.webkitRTCPeerConnection;window.RTCPeerConnection=undefined;window.webkitRTCPeerConnection=undefined;}catch(e){}' +
  '(function(){var s;window.acquireVsCodeApi=function(){return{postMessage:function(m){window.ReactNativeWebView.postMessage(JSON.stringify(m));},getState:function(){return s;},setState:function(v){s=v;return v;}};};' +
  // At document start documentElement can still be null; then the vars go on at DOMContentLoaded.
  `var css=${JSON.stringify(THEME_CSS)};if(document.documentElement){document.documentElement.style.cssText=css;}else{document.addEventListener('DOMContentLoaded',function(){document.documentElement.style.cssText=css;});}` +
  "document.addEventListener('DOMContentLoaded',function(){var b=document.body;b.classList.add('vscode-dark');b.dataset.vscodeThemeKind='vscode-dark';b.dataset.vscodeThemeName='Default Dark Modern';" +
  `var st=document.createElement('style');st.id='_defaultStyles';st.textContent=${JSON.stringify(DEFAULT_CSS)};document.head.prepend(st);});` +
  '})();true;';

export const WEBVIEW_ORIGIN = 'https://vscode-webview.vscode-cdn.net';

/** True for a message from this view's page: the bare origin (WebMessageListener) or a URL under its handle. */
export function fromWebviewOrigin(url: string | null | undefined, handle: string): boolean {
  return !url || url === WEBVIEW_ORIGIN || url.startsWith(`${WEBVIEW_ORIGIN}/${handle}/`);
}

type Props = {
  dto: WebviewDTO;
};

export function ExtWebView({dto}: Props) {
  return (
    <AnyWebView
      testID={`webview-${dto.id}`}
      style={styles.web}
      originWhitelist={['file://*', 'https://localhost*', 'http://localhost*', 'https://127.0.0.1*']}
      mixedContentMode="never"
      allowFileAccess
      source={{html: dto.html, baseUrl: 'file:///android_asset/'}}
      onMessage={(event: {nativeEvent: {data: string}}) => {
        try {
          postMessage(dto.id, JSON.parse(event.nativeEvent.data));
        } catch {
          postMessage(dto.id, event.nativeEvent.data);
        }
      }}
    />
  );
}

export function ExtHostWebView({handle}: {handle: string}) {
  const [dto, setDto] = useState(() => getExtWebview(handle));
  const ref = useRef<{injectJavaScript: (js: string) => void} | null>(null);

  const loaded = useRef(false);
  const outbox = useRef<string[]>([]);
  // A real postMessage, as VS Code's host frame does: the event is trusted and carries the page's own
  // origin. Webviews drop anything else (Codex checks the origin; Kilo Code also requires isTrusted,
  // which a synthetic MessageEvent never has). The page is the top frame, so source === window.parent.
  const inject = (json: string) =>
    ref.current?.injectJavaScript(`window.postMessage(JSON.parse(${JSON.stringify(json)}), location.origin);true;`);

  const [registered, setRegistered] = useState(false);
  // Bumped when the html changes after the first load: remounts the WebView so it fetches the new html.
  const [reloads, setReloads] = useState(0);
  const shownHtml = useRef<string | undefined>(undefined);
  const url = `${WEBVIEW_ORIGIN}/${handle}/index.html`;
  // Only the initial page loads in the view. A clicked web link opens in the phone's browser; a subframe
  // (Antigravity frames http://127.0.0.1:<port>) is not touched. Any other navigation is dropped.
  const navigate = (req: {url: string; isTopFrame?: boolean}) => {
    if (req.isTopFrame === false || req.url === url || req.url === 'about:blank') {
      return true;
    }
    if (/^https?:\/\//i.test(req.url)) {
      openExternal(req.url).catch(() => {});
    }
    return false;
  };

  useEffect(() => subscribeExtWebviews(() => setDto(getExtWebview(handle))), [handle]);
  const html = dto?.html;
  const options = dto?.options;
  useEffect(() => {
    if (!dto) {
      return;
    }
    NativeBRCoreApp.registerWebview(handle, dto.html, webviewRoots(dto));
    if (shownHtml.current !== undefined && shownHtml.current !== dto.html) {
      setReloads(n => n + 1);
    }
    shownHtml.current = dto.html;
    setRegistered(true);
    return () => NativeBRCoreApp.unregisterWebview(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, html, options]);
  useEffect(
    () => subscribeWebviewMessages(handle, json => (loaded.current ? inject(json) : outbox.current.push(json))),
    [handle],
  );

  if (!dto || !registered) {
    return null;
  }
  return (
    <AnyWebView
      key={reloads}
      ref={ref}
      testID={`ext-webview-${handle}`}
      style={styles.web}
      // '*' so every navigation reaches onShouldStartLoadWithRequest; a whitelist miss would hand the url to Linking.openURL, any scheme.
      originWhitelist={['*']}
      mixedContentMode="never"
      javaScriptEnabled={(dto.options as {enableScripts?: boolean} | undefined)?.enableScripts === true}
      source={{uri: url}}
      onLoadStart={() => {
        loaded.current = false;
      }}
      onLoadEnd={() => {
        loaded.current = true;
        const pending = outbox.current;
        outbox.current = [];
        pending.forEach(inject);
      }}
      injectedJavaScriptBeforeContentLoaded={VSCODE_API}
      injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={(req: {url: string; isTopFrame?: boolean}) => navigate(req)}
      onMessage={(e: {nativeEvent: {data: string; url?: string | null}}) => {
        // A nested frame (any origin) can call ReactNativeWebView.postMessage; only the top page is the webview.
        if (!fromWebviewOrigin(e.nativeEvent.url, handle)) {
          return;
        }
        let m: unknown = e.nativeEvent.data;
        try {
          m = JSON.parse(e.nativeEvent.data);
        } catch {}
        postToExtWebview(handle, m).catch(() => {});
      }}
    />
  );
}

const styles = StyleSheet.create({
  web: {flex: 1, backgroundColor: '#1e1e1e'},
});
