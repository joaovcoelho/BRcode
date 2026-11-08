/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useState} from 'react';
import {WebView} from 'react-native-webview';
import {openExternal} from '../host/app';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

const BASE_URL = 'file:///android_asset/';
const ASSET = `${BASE_URL}markdown/renderer.js`;
const EXTERNAL = /^(https?|mailto):/i;
const STYLE =
  'body{margin:0;background:transparent;color:#cccccc;font:14px system-ui,sans-serif;overflow-wrap:anywhere}' +
  'a{color:#4daafc}img{max-width:100%}pre,code{background:#2b2b2b;font-family:monospace}pre{padding:8px;overflow-x:auto}' +
  'blockquote{margin:0;padding-left:8px;border-left:3px solid #616161}table{border-collapse:collapse}' +
  'td,th{border:1px solid #3c3c3c;padding:4px}';

// `<` is escaped so the markdown cannot close the inline script element.
const literal = (text: string) => JSON.stringify(text).replace(/</g, '\\u003c');

export function markdownPage(text: string, allowImages: boolean): string {
  const csp = `default-src 'none'; script-src file: 'unsafe-inline'; style-src 'unsafe-inline'; img-src ${allowImages ? 'https: data:' : 'data:'};`;
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}"><style>${STYLE}</style></head><body>` +
    `<script src="${ASSET}"></script>` +
    `<script>brcodeRender(${literal(text)});` +
    (allowImages ? 'document.querySelectorAll("img").forEach(function(i){i.addEventListener("load",report)});' : '') +
    `function report(){window.ReactNativeWebView.postMessage(String(document.body.scrollHeight))}` +
    `new ResizeObserver(report).observe(document.body);report();</script></body></html>`
  );
}

type Props = {text: string; allowImages?: boolean; height?: number};

export function MarkdownView({text, allowImages = false, height}: Props): React.JSX.Element {
  const [measured, setMeasured] = useState(0);
  return (
    <AnyWebView
      testID="markdown-view"
      style={{height: height ?? measured, backgroundColor: 'transparent'}}
      originWhitelist={['file://*']}
      mixedContentMode="never"
      javaScriptEnabled
      scrollEnabled={height !== undefined}
      source={{html: markdownPage(text, allowImages), baseUrl: BASE_URL}}
      onShouldStartLoadWithRequest={(req: {url: string}) => {
        if (req.url === BASE_URL || req.url === 'about:blank') {
          return true;
        }
        if (EXTERNAL.test(req.url)) {
          openExternal(req.url).catch(() => {});
        }
        return false;
      }}
      onMessage={(e: {nativeEvent: {data: string}}) => {
        const h = Number(e.nativeEvent.data);
        if (Number.isFinite(h)) {
          setMeasured(Math.ceil(h));
        }
      }}
    />
  );
}
