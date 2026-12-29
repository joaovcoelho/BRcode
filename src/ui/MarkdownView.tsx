/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */

import React, {useMemo, useState} from 'react';
import {WebView} from 'react-native-webview';
import {openExternal} from '../host/app';
import type {ChromeTokens} from '../host/themes';
import {useChrome} from './shell/useChrome';

const AnyWebView = WebView as unknown as React.ComponentType<Record<string, unknown>>;

export const ASSET_BASE = 'file:///android_asset/';
export const SCRIPT_ASSET = `${ASSET_BASE}markdown/renderer.js`;
const MIN_HEIGHT = 24;
export const EXTERNAL = /^(https?|mailto):/i;
export const STYLE_ASSET = `${ASSET_BASE}markdown/renderer.css`;
// The variables VS Code's webview default styles and markdown.css read.
export const themeCss = (t: ChromeTokens, fontPx: number, fg = t.fgDim) =>
  `:root{--vscode-editor-foreground:${fg};--vscode-editor-background:transparent;` +
  `--vscode-font-family:system-ui,sans-serif;--vscode-font-size:${fontPx}px;--vscode-font-weight:normal;` +
  `--vscode-textCodeBlock-background:${t.card};--vscode-editor-font-family:monospace;--monaco-monospace-font:monospace;` +
  `--vscode-textPreformat-foreground:${t.fgSoft};--vscode-textPreformat-background:${t.hover};` +
  `--vscode-textBlockQuote-background:${t.card};--vscode-textBlockQuote-border:${t.handle};` +
  `--vscode-widget-border:${t.outline};--vscode-editorWidget-border:${t.outline};` +
  `--vscode-textLink-foreground:${t.link};--vscode-textLink-activeForeground:${t.link}}` +
  // Phone width: VS Code's 26px + 20px side padding leaves too little room for text.
  'html,body{padding-left:8px;padding-right:8px}';
export const RAW_NOTICE = 'Markdown renderer unavailable; showing the raw text.';

// `<` is escaped so the markdown cannot close the inline script element.
export const literal = (text: string) => JSON.stringify(text).replace(/</g, '\\u003c');

export function markdownPage(text: string, allowImages: boolean, tokens: ChromeTokens, fontPx: number): string {
  // A nonce only has to be unguessable by the markdown; the text is also sanitized by the renderer.
  const nonce = Math.random().toString(36).slice(2);
  const csp =
    // Chromium rejects a file:///path CSP source, so the asset tags carry the nonce too.
    `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; ` +
    `img-src ${allowImages ? 'https: data:' : 'data:'};`;
  const raw = literal(text);
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<meta http-equiv="Content-Security-Policy" content="${csp}"><link rel="stylesheet" nonce="${nonce}" href="${STYLE_ASSET}">` +
    `<style nonce="${nonce}">${themeCss(tokens, fontPx)}</style></head><body>` +
    `<script nonce="${nonce}" src="${SCRIPT_ASSET}"></script>` +
    `<script nonce="${nonce}">if(typeof brcodeRender==="function"){brcodeRender(${raw})}else{` +
    `var n=document.createElement("p");n.textContent=${literal(RAW_NOTICE)};document.body.appendChild(n);` +
    `var r=document.createElement("pre");r.textContent=${raw};document.body.appendChild(r)}` +
    (allowImages ? 'document.querySelectorAll("img").forEach(function(i){i.addEventListener("load",report)});' : '') +
    `function report(){window.ReactNativeWebView.postMessage(String(document.documentElement.scrollHeight))}` +
    `new ResizeObserver(report).observe(document.body);window.addEventListener("load",report);report();</script></body></html>`
  );
}

type Props = {text: string; allowImages?: boolean; height?: number};

export function MarkdownView({text, allowImages = false, height}: Props): React.JSX.Element {
  const {tokens, z} = useChrome();
  const [measured, setMeasured] = useState(0);
  const fontPx = z(14);
  // Memoized: a new nonce would change the source and reload the WebView on every measure.
  const html = useMemo(() => markdownPage(text, allowImages, tokens, fontPx), [text, allowImages, tokens, fontPx]);
  return (
    <AnyWebView
      testID="markdown-view"
      style={{height: height ?? measured, minHeight: MIN_HEIGHT, backgroundColor: 'transparent'}}
      originWhitelist={['file://*']}
      mixedContentMode="never"
      javaScriptEnabled
      scrollEnabled={height !== undefined}
      source={{html, baseUrl: ASSET_BASE}}
      onShouldStartLoadWithRequest={(req: {url: string}) => {
        if (req.url === ASSET_BASE || req.url.startsWith(`${ASSET_BASE}#`) || req.url === 'about:blank') {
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
