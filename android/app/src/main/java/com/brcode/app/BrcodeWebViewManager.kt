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
  }
}
