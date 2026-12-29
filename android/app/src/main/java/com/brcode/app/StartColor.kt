/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.app.Activity
import android.content.Context
import android.graphics.Color
import android.graphics.drawable.ColorDrawable

/** The window's colour before React Native draws: the editor colour of the theme the app last used. */
object StartColor {
  private const val PREFS = "brcode.start"
  private const val KEY = "color"

  private fun prefs(activity: Activity) = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun save(activity: Activity, color: String) {
    prefs(activity).edit().putString(KEY, color).apply()
    activity.runOnUiThread { paint(activity, color) }
  }

  fun apply(activity: Activity) {
    prefs(activity).getString(KEY, null)?.let { paint(activity, it) }
  }

  private fun paint(activity: Activity, color: String) =
    activity.window.setBackgroundDrawable(ColorDrawable(Color.parseColor(color)))
}
