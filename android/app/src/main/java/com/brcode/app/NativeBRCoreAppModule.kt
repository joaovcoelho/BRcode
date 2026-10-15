/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.brcode.specs.NativeBRCoreAppSpec
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import java.io.File

class NativeBRCoreAppModule(reactContext: ReactApplicationContext) :
  NativeBRCoreAppSpec(reactContext) {

  override fun clipboard(text: String?): String {
    val clipboard =
      reactApplicationContext.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    if (text != null) {
      clipboard.setPrimaryClip(ClipData.newPlainText("brcode", text))
      return text
    }
    val clip = clipboard.primaryClip ?: return ""
    if (clip.itemCount == 0) {
      return ""
    }
    return clip.getItemAt(0).coerceToText(reactApplicationContext)?.toString() ?: ""
  }

  override fun share(title: String, text: String, promise: Promise) {
    val activity =
      reactApplicationContext.currentActivity
        ?: run {
          promise.reject("NO_ACTIVITY", "no activity")
          return
        }
    try {
      val intent =
        Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_SUBJECT, title)
          putExtra(Intent.EXTRA_TEXT, text)
        }
      activity.startActivity(Intent.createChooser(intent, title))
      promise.resolve(null)
    } catch (err: Exception) {
      promise.reject("SHARE_FAILED", err.message, err)
    }
  }

  override fun openExternal(url: String, promise: Promise) {
    if (url.isBlank()) {
      promise.reject("EMPTY", "empty url")
      return
    }
    val activity =
      reactApplicationContext.currentActivity
        ?: run {
          promise.reject("NO_ACTIVITY", "no activity")
          return
        }
    try {
      activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
      promise.resolve(null)
    } catch (err: Exception) {
      promise.reject("OPEN_FAILED", err.message, err)
    }
  }

  override fun appDirs(): WritableMap {
    val ctx = reactApplicationContext
    val files = ctx.filesDir
    val userData = File(files, "user").also { it.mkdirs() }
    val extensions = File(files, "extensions").also { it.mkdirs() }
    return Arguments.createMap().apply {
      putString("appRoot", files.absolutePath)
      putString("tmpDir", ctx.cacheDir.absolutePath)
      putString("userDataPath", userData.absolutePath)
      putString("extensionsPath", extensions.absolutePath)
      putString("nativeLibDir", ctx.applicationInfo.nativeLibraryDir)
    }
  }

  override fun moveTaskToBack() {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread { activity.moveTaskToBack(true) }
  }

  companion object {
    const val NAME = NativeBRCoreAppSpec.NAME
  }
}
