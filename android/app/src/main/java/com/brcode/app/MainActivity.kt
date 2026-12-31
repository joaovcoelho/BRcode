/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Intent
import android.content.res.Configuration
import android.graphics.Rect
import android.os.Bundle
import android.view.WindowInsets
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "BRcode"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  /** The theme's colour from the last run: the style only knows the default theme. */
  override fun onCreate(savedInstanceState: Bundle?) {
    StartColor.apply(this)
    super.onCreate(savedInstanceState)
    // A restored or reopened-from-Recents activity carries the old intent again.
    if (savedInstanceState == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
      AgentNotifications.opened(this, intent)
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    AgentNotifications.opened(this, intent)
  }

  /** The React tree goes with the activity; see forgetWork. */
  override fun onDestroy() {
    if (!isChangingConfigurations) SessionService.forgetWork(applicationContext)
    super.onDestroy()
  }

  /** Keeps system Back from taking the left-edge swipe that opens the drawer (EdgeSwipe.tsx). */
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      applyGestureExclusion()
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    applyGestureExclusion()
  }

  /** Portrait only: the strip sits below the status bar, the 48 dp title bar and the 40 dp tab strip. */
  private fun applyGestureExclusion() {
    val decor = window.decorView
    if (resources.configuration.orientation != Configuration.ORIENTATION_PORTRAIT) {
      decor.systemGestureExclusionRects = emptyList()
      return
    }
    val density = resources.displayMetrics.density
    val statusBar = decor.rootWindowInsets?.getInsets(WindowInsets.Type.systemBars())?.top ?: 0
    val top = statusBar + (EDGE_TOP_DP * density).toInt()
    decor.systemGestureExclusionRects =
        listOf(Rect(0, top, (EDGE_WIDTH_DP * density).toInt(), top + (EDGE_HEIGHT_DP * density).toInt()))
  }

  private companion object {
    const val EDGE_WIDTH_DP = 32
    const val EDGE_TOP_DP = 88
    const val EDGE_HEIGHT_DP = 200
  }
}
