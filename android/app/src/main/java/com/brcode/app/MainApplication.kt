/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // react-native-webview stays autolinked (its codegen); its package is swapped for one whose WebViews get BrcodeWebViewClient (U12).
          removeAll { it is com.reactnativecommunity.webview.RNCWebViewPackage }
          add(BrcodeWebViewPackage())
          add(BRCoreFSPackage())
          add(BRCorePtyPackage())
          add(BRCoreProcPackage())
          add(BRCoreAppPackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    AgentNotifications.clearOld(this)
    loadReactNative(this)
    installServiceWorkerBlock()
  }
}
