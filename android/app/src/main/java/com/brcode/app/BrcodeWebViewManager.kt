/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import com.facebook.react.uimanager.ThemedReactContext
import com.reactnativecommunity.webview.RNCWebViewManager
import com.reactnativecommunity.webview.RNCWebViewWrapper

/** The library's new-arch manager (getName() stays "RNCWebView") with BrcodeWebViewClient on each WebView. */
class BrcodeWebViewManager : RNCWebViewManager() {
  // The super call only sets a plain RNCWebViewClient, so it is skipped.
  override fun addEventEmitters(reactContext: ThemedReactContext, view: RNCWebViewWrapper) {
    view.webView.webViewClient = BrcodeWebViewClient()
  }
}
