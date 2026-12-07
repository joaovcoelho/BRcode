/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.graphics.Rect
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

  /** Keeps system Back from taking the left-edge swipe that opens the drawer (EdgeSwipe.tsx). */
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      val density = resources.displayMetrics.density
      val top = (EDGE_TOP_DP * density).toInt()
      window.decorView.systemGestureExclusionRects =
          listOf(Rect(0, top, (EDGE_WIDTH_DP * density).toInt(), top + (EDGE_HEIGHT_DP * density).toInt()))
    }
  }

  private companion object {
    const val EDGE_WIDTH_DP = 32
    const val EDGE_TOP_DP = 88
    const val EDGE_HEIGHT_DP = 200
  }
}
