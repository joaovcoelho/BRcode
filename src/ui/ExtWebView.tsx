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
  markPageTouched,
  postToExtWebview,
  subscribeExtWebviews,
  subscribeWebviewMessages,
  webviewRoots,
} from '../host/extWebviews';
import {themeOf, type Theme} from '../host/themes';
import type {WebviewDTO} from '../host/webview';
import {postMessage} from '../host/webview';
import {ask, clearFocus, setFocus, show} from './keyboard/controller';
import {webviewKeyJs} from './keyboard/deliver';
import {isSuppressed, pageFlag, physicalTap, watchSuppressed} from './keyboard/physical';
import {WEBVIEW_FOCUS_JS, parseWebviewFocus} from './monaco/protocol';
import {useChrome, useStyles, type Chrome} from './shell/useChrome';
import {WEBVIEW_SELECTION_JS} from './webviewSelection';
import {DELIVER_WITH_BYTES, STRINGIFY_WITH_BYTES} from './webviewBytes';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

// The --vscode-* variables, body classes and default styles a desktop webview gets (VS Code's webview/browser/themeing.ts).
const FONT_VARS: {[name: string]: string} = {
  'font-family': 'system-ui, sans-serif',
  'font-size': '13px',
  'font-weight': 'normal',
  'editor-font-family': 'monospace',
  'editor-font-size': '14px',
};
const themeCss = ({colors}: Theme) =>
  Object.entries({...FONT_VARS, ...colors})
    .map(([name, value]) => `--vscode-${name.replace(/\./g, '-')}:${value}`)
    .join(';');
const DEFAULT_CSS =
  'body{background:transparent;color:var(--vscode-foreground);font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);margin:0;padding:0 20px}a{color:var(--vscode-textLink-foreground)}';

/** The body classes and the kind of each theme type. */
const BODY_CLASSES: {[type: string]: string[]} = {
  light: ['vscode-light'],
  dark: ['vscode-dark'],
  hcDark: ['vscode-high-contrast'],
  hcLight: ['vscode-high-contrast', 'vscode-high-contrast-light'],
};
const ALL_BODY_CLASSES = [...new Set(Object.values(BODY_CLASSES).flat())];
/** JS for a page whose body is `b`. */
const markBody = ({id, label, type}: Theme) =>
  `b.classList.remove.apply(b.classList,${JSON.stringify(ALL_BODY_CLASSES)});b.classList.add.apply(b.classList,${JSON.stringify(BODY_CLASSES[type])});b.dataset.vscodeThemeKind=${JSON.stringify(BODY_CLASSES[type].at(-1))};b.dataset.vscodeThemeName=${JSON.stringify(label)};b.dataset.vscodeThemeId=${JSON.stringify(id)};`;

/** Swaps the variables and the body theme classes of a page that is already running. */
const applyThemeJs = (theme: Theme) =>
  `(function(){document.documentElement.style.cssText=${JSON.stringify(themeCss(theme))};var b=document.body;if(b){${markBody(theme)}}})();true;`;

// The VS Code webview API; ponytail: getState/setState live only while the page lives, unless the caller keeps the state.
const vscodeApi = (theme: Theme) =>
  'try{delete window.RTCPeerConnection;delete window.webkitRTCPeerConnection;window.RTCPeerConnection=undefined;window.webkitRTCPeerConnection=undefined;}catch(e){}' +
  `(function(){var keep=window.brcodeKeptState,s=keep&&keep.v;var stringify=${STRINGIFY_WITH_BYTES};` +
  'window.acquireVsCodeApi=function(){return{postMessage:function(m){window.ReactNativeWebView.postMessage(stringify(m));},getState:function(){return s;},setState:function(v){s=v;if(keep){window.ReactNativeWebView.postMessage(JSON.stringify({brcodeState:v}));}return v;}};};' +
  // At document start documentElement can still be null; then the vars go on at DOMContentLoaded.
  `var css=${JSON.stringify(themeCss(theme))};if(document.documentElement){document.documentElement.style.cssText=css;}else{document.addEventListener('DOMContentLoaded',function(){document.documentElement.style.cssText=css;});}` +
  `document.addEventListener('DOMContentLoaded',function(){var b=document.body;${markBody(theme)}` +
  `var st=document.createElement('style');st.id='_defaultStyles';st.textContent=${JSON.stringify(DEFAULT_CSS)};document.head.prepend(st);});` +
  '})();true;';
const PAGE_JS = WEBVIEW_FOCUS_JS + WEBVIEW_SELECTION_JS;
const startScripts = new Map<string, string>();
/** Built once per theme: it holds every colour of it. */
function startScript(theme: Theme): string {
  if (!startScripts.has(theme.id)) {
    startScripts.set(theme.id, vscodeApi(theme) + PAGE_JS);
  }
  return startScripts.get(theme.id)!;
}

/** What a custom editor's page saved with setState, so the page finds its place when its tab shows again. */
const keptStates = new Map<string, unknown>();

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
  const touch = useRef({x: 0, y: 0});
  useEffect(() => watchSuppressed(on => web.current?.injectJavaScript(pageFlag(on))), [web]);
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
      if (!isSuppressed()) {
        show();
      } else if (physicalTap(web, touch.current.x, touch.current.y)) {
        ask();
      }
    } else if (next !== null) {
      report(next);
    }
    return next !== null;
  };
  const onTouchStart = (e?: {nativeEvent?: {pageX: number; pageY: number}}) => {
    touch.current = {x: e?.nativeEvent?.pageX ?? 0, y: e?.nativeEvent?.pageY ?? 0};
  };
  return {onFocusMessage, onTouchStart, blur: () => report(false)};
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
      injectedJavaScriptBeforeContentLoaded={(isSuppressed() ? pageFlag(true) : '') + PAGE_JS}
      onTouchStart={keyboard.onTouchStart}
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

/** `stateKey` keeps the page's state after the webview is gone, as VS Code does for a hidden editor. */
export function ExtHostWebView({handle, stateKey}: {handle: string; stateKey?: string}) {
  const styles = useStyles(makeStyles);
  const {themeId} = useChrome();
  const [dto, setDto] = useState(() => getExtWebview(handle));
  const ref = useRef<WebRef | null>(null);
  const keyboard = useWebviewKeyboard(ref);

  // Read once: the start script of a running page does not change.
  const [kept] = useState(() => (stateKey ? `window.brcodeKeptState=${JSON.stringify({v: keptStates.get(stateKey)})};` : ''));
  const loaded = useRef(false);
  const outbox = useRef<string[]>([]);
  // A real postMessage, as VS Code's host frame does: the event is trusted and carries the page's own
  // origin. Webviews drop anything else (Codex checks the origin; Kilo Code also requires isTrusted,
  // which a synthetic MessageEvent never has). The page is the top frame, so source === window.parent.
  const inject = (json: string) =>
    ref.current?.injectJavaScript(`${DELIVER_WITH_BYTES}(${JSON.stringify(json)});true;`);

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
      ref.current?.injectJavaScript(applyThemeJs(themeOf(themeId)));
    }
  }, [themeId]);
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
    return () => {
      NativeBRCoreApp.unregisterWebview(handle);
    };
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
      onRenderProcessGone={() => {
        loaded.current = false;
        setReloads(n => n + 1);
      }}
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
        markPageTouched(handle, false);
        keyboard.blur(); // a reloaded page sends no focusout
      }}
      onTouchStart={(e: {nativeEvent?: {pageX: number; pageY: number}}) => {
        markPageTouched(handle);
        keyboard.onTouchStart(e);
      }}
      onLoadEnd={() => {
        // Else a hardware key still types in the editor behind a custom editor.
        if (dto.kind === 'custom') {
          ref.current?.requestFocus?.();
        }
        loaded.current = true;
        if (isSuppressed()) {
          ref.current?.injectJavaScript(pageFlag(true));
        }
        const pending = outbox.current;
        outbox.current = [];
        pending.forEach(inject);
      }}
      injectedJavaScriptBeforeContentLoaded={(isSuppressed() ? pageFlag(true) : '') + kept + startScript(themeOf(themeId))}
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
        if (stateKey && typeof m === 'object' && m !== null && 'brcodeState' in m) {
          keptStates.set(stateKey, m.brcodeState);
          return;
        }
        postToExtWebview(handle, m).catch(() => {});
      }}
    />
  );
}

const makeStyles = ({tokens}: Chrome) =>
  StyleSheet.create({
    web: {flex: 1, backgroundColor: tokens.bg},
  });
