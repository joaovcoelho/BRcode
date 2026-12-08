/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.util.Log
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativecommunity.webview.RNCWebViewManager
import com.reactnativecommunity.webview.RNCWebViewWrapper
import java.util.WeakHashMap

/** The library's new-arch manager (getName() stays "RNCWebView") with BrcodeWebViewClient on each WebView. */
class BrcodeWebViewManager : RNCWebViewManager() {
  private val startScripts = WeakHashMap<RNCWebViewWrapper, ScriptHandler>()
  private var fallbackLogged = false

  // The super call only sets a plain RNCWebViewClient, so it is skipped.
  override fun addEventEmitters(reactContext: ThemedReactContext, view: RNCWebViewWrapper) {
    view.webView.webViewClient = BrcodeWebViewClient()
    // Older system WebViews (Chromium < 119, e.g. many emulator images) lack APIs that extension pages and
    // their loopback frames call (Antigravity: Promise.withResolvers); every frame gets them before its scripts.
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      WebViewCompat.addDocumentStartJavaScript(view.webView, POLYFILLS, setOf("*"))
      // Origin rules cannot match any port, so the script checks the host itself.
      WebViewCompat.addDocumentStartJavaScript(view.webView, LOOPBACK_PARENT, setOf("*"))
    }
  }

  // As in VS Code, acquireVsCodeApi must exist before the page's first script. The library runs this
  // script with evaluateJavascript once the page starts, which races the page; a document-start script
  // runs first, whatever the page's CSP.
  override fun setInjectedJavaScriptBeforeContentLoaded(view: RNCWebViewWrapper, value: String?) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      if (!fallbackLogged) {
        fallbackLogged = true
        Log.w("BRWebView", "document-start scripts unsupported; acquireVsCodeApi may race the page")
      }
      super.setInjectedJavaScriptBeforeContentLoaded(view, value)
      return
    }
    startScripts.remove(view)?.remove()
    if (!value.isNullOrEmpty()) {
      startScripts[view] = WebViewCompat.addDocumentStartJavaScript(view.webView, value, setOf(WEBVIEW_ORIGIN))
    }
  }

  private companion object {
    // Must match WEBVIEW_ORIGIN in src/ui/ExtWebView.tsx.
    const val WEBVIEW_ORIGIN = "https://vscode-webview.vscode-cdn.net"

    // Local agent UIs (Antigravity) accept messages only from a VS Code desktop parent (vscode-webview://),
    // or from a vscode-cdn.net frame whose top window is localhost. Our extension view is a vscode-cdn.net
    // top window, so its messages were dropped and the page never started. Inside a loopback frame, messages
    // from that parent now carry a vscode-webview:// origin; nothing else changes.
    const val LOOPBACK_PARENT = """
(() => {
  const host = location.hostname;
  if ((host !== '127.0.0.1' && host !== 'localhost') || window.parent === window) return;
  const origin = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'origin');
  Object.defineProperty(MessageEvent.prototype, 'origin', {
    configurable: true,
    get() {
      const value = origin.get.call(this);
      return value === '$WEBVIEW_ORIGIN' && this.source === window.parent ? 'vscode-webview://brcode' : value;
    },
  });
})();
"""
    const val POLYFILLS = """
if (!Promise.withResolvers) {
  Promise.withResolvers = function () {
    let resolve, reject;
    const promise = new this((res, rej) => { resolve = res; reject = rej; });
    return {promise, resolve, reject};
  };
}
if (!Object.groupBy) {
  Object.groupBy = function (items, key) {
    const out = Object.create(null);
    let i = 0;
    for (const item of items) { const k = key(item, i++); (out[k] ??= []).push(item); }
    return out;
  };
}
if (!Map.groupBy) {
  Map.groupBy = function (items, key) {
    const out = new Map();
    let i = 0;
    for (const item of items) { const k = key(item, i++); if (!out.has(k)) out.set(k, []); out.get(k).push(item); }
    return out;
  };
}
"""
  }
}
