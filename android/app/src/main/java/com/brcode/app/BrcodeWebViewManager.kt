/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.text.InputType
import android.util.Log
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativecommunity.webview.RNCWebView
import com.reactnativecommunity.webview.RNCWebViewManager
import com.reactnativecommunity.webview.RNCWebViewManagerImpl
import com.reactnativecommunity.webview.RNCWebViewWrapper
import java.util.WeakHashMap

/**
 * A web view whose code editor gets every key as it is typed. Keyboards send a normal field a word in progress and
 * replace it with each letter; Monaco loses the first letter of that word until it ends, and the keyboard may correct
 * it. A visible password field gets plain letters, as the terminal does. Other pages keep word suggestions, but no
 * keyboard may change a word there by itself.
 */
private class ExactKeysWebView(context: ThemedReactContext) : RNCWebView(context) {
  override fun onCreateInputConnection(outAttrs: EditorInfo): InputConnection? {
    val connection = super.onCreateInputConnection(outAttrs)
    if (outAttrs.inputType and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_TEXT) {
      outAttrs.inputType =
        if (url?.startsWith(EDITOR_PAGE) == true) RAW_TEXT else outAttrs.inputType and InputType.TYPE_TEXT_FLAG_AUTO_CORRECT.inv()
    }
    return connection
  }

  private companion object {
    const val EDITOR_PAGE = "file:///android_asset/monaco/"
    const val RAW_TEXT = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD or
      InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS or InputType.TYPE_TEXT_FLAG_MULTI_LINE
  }
}

/** The library's new-arch manager (getName() stays "RNCWebView") with BrcodeWebViewClient on each WebView. */
class BrcodeWebViewManager : RNCWebViewManager() {
  private val startScripts = WeakHashMap<RNCWebViewWrapper, ScriptHandler>()
  private var fallbackLogged = false

  override fun createViewInstance(context: ThemedReactContext): RNCWebViewWrapper =
    RNCWebViewManagerImpl(true).createViewInstance(context, ExactKeysWebView(context))

  // The super call only sets a plain RNCWebViewClient, so it is skipped.
  override fun addEventEmitters(reactContext: ThemedReactContext, view: RNCWebViewWrapper) {
    val client = BrcodeWebViewClient()
    view.webView.webViewClient = client
    client.endWhenStuck(view.webView)
    // Older system WebViews (Chromium < 119, e.g. many emulator images) lack APIs that extension pages and
    // their loopback frames call (Antigravity: Promise.withResolvers); every frame gets them before its scripts.
    if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
      WebViewCompat.addDocumentStartJavaScript(view.webView, POLYFILLS, setOf("*"))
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
    // A loopback origin, as code-server's: local agent UIs (Antigravity) trust a localhost parent and list it in
    // frame-ancestors. Port 80 cannot be bound by an app, so no real server owns it.
    const val WEBVIEW_ORIGIN = "http://localhost"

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
