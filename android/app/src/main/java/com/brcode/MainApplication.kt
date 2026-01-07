/*
 * Copyright (c) 2025 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file for details.
 */

package com.brcode

import android.app.Application
import com.brcode.BuildConfig
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.load
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.defaults.DefaultReactNativeHost
import com.facebook.soloader.SoLoader
import com.brcode.bridge.BRCorePackage

class MainApplication : Application(), ReactApplication {

  override val reactNativeHost: ReactNativeHost =
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
              add(BRCorePackage())
            }

        override fun getJSMainModuleName(): String = "index"

        override fun getUseDeveloperSupport(): Boolean = BuildConfig.DEBUG

        override val isNewArchEnabled: Boolean = BuildConfig.IS_NEW_ARCHITECTURE_ENABLED
        override val isHermesEnabled: Boolean = BuildConfig.IS_HERMES_ENABLED
      }

  override val reactHost: ReactHost
    get() = getDefaultReactHost(applicationContext, reactNativeHost)

  override fun onCreate() {
    super.onCreate()
    
    try {
      // 1. Initialize standard SoLoader
      SoLoader.init(this, false)
      
      // NOTE: BRCore library is loaded in BRCore.kt companion object init block
      // This ensures the library is loaded before module instance creation
      
      // 2. Load New Architecture if enabled
      if (BuildConfig.IS_NEW_ARCHITECTURE_ENABLED) {
        load()
      }
    } catch (e: Exception) {
      // Safety net: Show crash details for debugging
      android.util.Log.e("BRcode", "Startup Error", e)
      android.os.Handler(android.os.Looper.getMainLooper()).post {
        android.widget.Toast.makeText(
          applicationContext,
          "Startup Error: ${e.message}",
          android.widget.Toast.LENGTH_LONG
        ).show()
      }
      throw e // Rethrow to ensure the app doesn't continue in a broken state
    }
  }
}
