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
import {isLightTheme} from '../host/themes';
import type {WebviewDTO} from '../host/webview';
import {postMessage} from '../host/webview';
import {clearFocus, setFocus, show} from './keyboard/controller';
import {webviewKeyJs} from './keyboard/deliver';
import {WEBVIEW_FOCUS_JS, parseWebviewFocus} from './monaco/protocol';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {WEBVIEW_SELECTION_JS} from './webviewSelection';
import {PARSE_WITH_BYTES, STRINGIFY_WITH_BYTES} from './webviewBytes';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

// The --vscode-* variables, body classes and default styles a desktop webview gets: the Dark Modern or Light Modern table.
const COMMON_VARS: {[name: string]: string} = {
  'font-family': 'system-ui, sans-serif',
  'font-size': '13px',
  'font-weight': 'normal',
  'editor-font-family': 'monospace',
  'editor-font-size': '14px',
};
const DARK_VARS: {[name: string]: string} = {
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
// Values from vendor light_modern.json.
const LIGHT_VARS: {[name: string]: string} = {
  foreground: '#3B3B3B',
  descriptionForeground: '#3B3B3B',
  errorForeground: '#F85149',
  focusBorder: '#005FB8',
  'editor-background': '#FFFFFF',
  'editor-foreground': '#3B3B3B',
  'sideBar-background': '#F8F8F8',
  'panel-background': '#F8F8F8',
  'button-background': '#005FB8',
  'button-foreground': '#FFFFFF',
  'button-hoverBackground': '#0258A8',
  'button-secondaryBackground': '#E5E5E5',
  'button-secondaryForeground': '#3B3B3B',
  'input-background': '#FFFFFF',
  'input-foreground': '#3B3B3B',
  'input-border': '#CECECE',
  'input-placeholderForeground': '#767676',
  'dropdown-background': '#FFFFFF',
  'dropdown-foreground': '#3B3B3B',
  'textLink-foreground': '#005FB8',
  'textLink-activeForeground': '#005FB8',
  'textCodeBlock-background': '#F8F8F8',
  'badge-background': '#CCCCCC',
  'badge-foreground': '#3B3B3B',
  'widget-border': '#E5E5E5',
  'editorWidget-background': '#F8F8F8',
  'list-hoverBackground': '#F2F2F2',
  'list-activeSelectionBackground': '#E8E8E8',
  'scrollbarSlider-background': '#64646466',
};
const themeCss = (light: boolean) =>
  Object.entries({...COMMON_VARS, ...(light ? LIGHT_VARS : DARK_VARS)})
    .map(([name, value]) => `--vscode-${name}:${value}`)
    .join(';');
const DEFAULT_CSS =
  'body{background:transparent;color:var(--vscode-foreground);font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);margin:0;padding:0 20px}a{color:var(--vscode-textLink-foreground)}';

const themeName = (light: boolean) => (light ? 'Default Light Modern' : 'Default Dark Modern');
const themeKind = (light: boolean) => (light ? 'vscode-light' : 'vscode-dark');

/** Swaps the variables and the body theme classes of a page that is already running. */
const applyThemeJs = (light: boolean) =>
  `(function(){document.documentElement.style.cssText=${JSON.stringify(themeCss(light))};var b=document.body;if(b){b.classList.remove('vscode-light','vscode-dark');b.classList.add(${JSON.stringify(themeKind(light))});b.dataset.vscodeThemeKind=${JSON.stringify(themeKind(light))};b.dataset.vscodeThemeName=${JSON.stringify(themeName(light))};}})();true;`;

// The VS Code webview API; ponytail: getState/setState live only while the page lives.
const vscodeApi = (light: boolean) =>
  'try{delete window.RTCPeerConnection;delete window.webkitRTCPeerConnection;window.RTCPeerConnection=undefined;window.webkitRTCPeerConnection=undefined;}catch(e){}' +
  `(function(){var s;var stringify=${STRINGIFY_WITH_BYTES};` +
  'window.acquireVsCodeApi=function(){return{postMessage:function(m){window.ReactNativeWebView.postMessage(stringify(m));},getState:function(){return s;},setState:function(v){s=v;return v;}};};' +
  // At document start documentElement can still be null; then the vars go on at DOMContentLoaded.
  `var css=${JSON.stringify(themeCss(light))};if(document.documentElement){document.documentElement.style.cssText=css;}else{document.addEventListener('DOMContentLoaded',function(){document.documentElement.style.cssText=css;});}` +
  `document.addEventListener('DOMContentLoaded',function(){var b=document.body;b.classList.add(${JSON.stringify(themeKind(light))});b.dataset.vscodeThemeKind=${JSON.stringify(themeKind(light))};b.dataset.vscodeThemeName=${JSON.stringify(themeName(light))};` +
  `var st=document.createElement('style');st.id='_defaultStyles';st.textContent=${JSON.stringify(DEFAULT_CSS)};document.head.prepend(st);});` +
  '})();true;';
const PAGE_JS = WEBVIEW_FOCUS_JS + WEBVIEW_SELECTION_JS;
const VSCODE_API = {dark: vscodeApi(false) + PAGE_JS, light: vscodeApi(true) + PAGE_JS};

export const WEBVIEW_ORIGIN = 'http://localhost';

/** True for a message from this view's page: the bare origin (WebMessageListener) or a URL under its handle. */
export function fromWebviewOrigin(url: string | null | undefined, handle: string): boolean {
  return !url || url === WEBVIEW_ORIGIN || url.startsWith(`${WEBVIEW_ORIGIN}/${handle}/`);
}

type Props = {
  dto: WebviewDTO;
};

// Gives back the inputmode WEBVIEW_FOCUS_JS took from an autofocused field. The refocus is not reported:
// its focusout is stopped at the window, and brcodeDown marks the focus as asked for.
// shortcut: top frame only; a field inside a nested frame still needs a tap.
export const WEBVIEW_SHOW_KEYBOARD_JS =
  '(function(){var t=document.activeElement;if(!t||t.brcodeInputMode===undefined){return;}' +
  't.inputMode=t.brcodeInputMode;delete t.brcodeInputMode;var stop=function(e){e.stopImmediatePropagation();};' +
  "window.addEventListener('focusout',stop,true);t.blur();window.removeEventListener('focusout',stop,true);" +
  't.brcodeDown=Date.now();t.focus();})();true;';

type WebRef = {injectJavaScript: (js: string) => void; requestFocus?: () => void};

/** Reports this view's page focus to the keyboard controller. */
function useWebviewKeyboard(web: React.RefObject<WebRef | null>) {
  const focused = useRef(false);
  const report = (next: boolean) => {
    if (next) {
      setFocus(
        'webview',
        () => {
          web.current?.injectJavaScript(WEBVIEW_SHOW_KEYBOARD_JS);
          web.current?.requestFocus?.();
        },
        stroke => web.current?.injectJavaScript(webviewKeyJs(stroke)),
      );
    } else if (focused.current) {
      clearFocus('webview');
    }
    focused.current = next;
  };
  // Another webview's unmount must not clear a surface this one never had.
  useEffect(
    () => () => {
      if (focused.current) {
        clearFocus('webview');
      }
    },
    [],
  );
  /** True when the message was a focus report or a keyboard tap. */
  const onFocusMessage = (raw: string) => {
    const next = parseWebviewFocus(raw);
    if (next === 'tap') {
      report(true); // the tap comes before the focus report
      show();
    } else if (next !== null) {
      report(next);
    }
    return next !== null;
  };
  return {onFocusMessage, blur: () => report(false)};
}

export function ExtWebView({dto}: Props) {
  const styles = useStyles(makeStyles);
  const web = useRef<WebRef | null>(null);
  const keyboard = useWebviewKeyboard(web);
  return (
    <AnyWebView
      ref={web}
      testID={`webview-${dto.id}`}
      style={styles.web}
      originWhitelist={['file://*', 'https://localhost*', 'http://localhost*', 'https://127.0.0.1*']}
      mixedContentMode="never"
      allowFileAccess
      source={{html: dto.html, baseUrl: 'file:///android_asset/'}}
      injectedJavaScriptBeforeContentLoaded={PAGE_JS}
      onMessage={(event: {nativeEvent: {data: string}}) => {
        if (keyboard.onFocusMessage(event.nativeEvent.data)) {
          return;
        }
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
  const styles = useStyles(makeStyles);
  const light = isLightTheme(useChrome().themeId);
  const [dto, setDto] = useState(() => getExtWebview(handle));
  const ref = useRef<WebRef | null>(null);
  const keyboard = useWebviewKeyboard(ref);

  const loaded = useRef(false);
  const outbox = useRef<string[]>([]);
  // A real postMessage, as VS Code's host frame does: the event is trusted and carries the page's own
  // origin. Webviews drop anything else (Codex checks the origin; Kilo Code also requires isTrusted,
  // which a synthetic MessageEvent never has). The page is the top frame, so source === window.parent.
  const inject = (json: string) =>
    ref.current?.injectJavaScript(`window.postMessage(${PARSE_WITH_BYTES}(${JSON.stringify(json)}), location.origin);true;`);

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
  // A theme change reaches a page that is already running; a page still loading gets it from the injected script.
  useEffect(() => {
    if (loaded.current) {
      ref.current?.injectJavaScript(applyThemeJs(light));
    }
  }, [light]);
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
      // Lay out at the view's width, as in VS Code's iframe; the wide 980 px viewport shrank pages with no viewport meta.
      scalesPageToFit={false}
      javaScriptEnabled={(dto.options as {enableScripts?: boolean} | undefined)?.enableScripts === true}
      source={{uri: url}}
      onLoadStart={() => {
        loaded.current = false;
        keyboard.blur(); // a reloaded page sends no focusout
      }}
      onLoadEnd={() => {
        loaded.current = true;
        const pending = outbox.current;
        outbox.current = [];
        pending.forEach(inject);
      }}
      injectedJavaScriptBeforeContentLoaded={light ? VSCODE_API.light : VSCODE_API.dark}
      injectedJavaScriptBeforeContentLoadedForMainFrameOnly={false}
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={(req: {url: string; isTopFrame?: boolean}) => navigate(req)}
      onMessage={(e: {nativeEvent: {data: string; url?: string | null}}) => {
        // A nested frame (any origin) can call ReactNativeWebView.postMessage; only the top page is the webview.
        if (!fromWebviewOrigin(e.nativeEvent.url, handle)) {
          return;
        }
        if (keyboard.onFocusMessage(e.nativeEvent.data)) {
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

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    web: {flex: 1, backgroundColor: tokens.bg},
  });
