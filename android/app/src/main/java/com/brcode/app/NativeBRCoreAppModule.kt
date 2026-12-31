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
import android.hardware.input.InputManager
import android.os.Handler
import android.os.Looper
import android.view.InputDevice
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.NotificationManager
import android.content.ComponentName
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.inputmethod.InputMethodManager
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.view.WindowCompat
import com.brcode.specs.NativeBRCoreAppSpec
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import org.json.JSONObject
import java.io.File

class NativeBRCoreAppModule(reactContext: ReactApplicationContext) :
  NativeBRCoreAppSpec(reactContext) {

  private val inputDevices = reactContext.getSystemService(InputManager::class.java)

  private val inputListener =
    object : InputManager.InputDeviceListener {
      override fun onInputDeviceAdded(deviceId: Int) = changed()

      override fun onInputDeviceRemoved(deviceId: Int) = changed()

      override fun onInputDeviceChanged(deviceId: Int) = changed()

      private fun changed() {
        reactApplicationContext.emitIfActive("brcodeInputDevices", null)
      }
    }

  init {
    AgentNotifications.onAction = { reactApplicationContext.emitIfActive("brcodeNotificationAction", null) }
    inputDevices.registerInputDeviceListener(inputListener, Handler(Looper.getMainLooper()))
  }

  override fun invalidate() {
    AgentNotifications.onAction = null
    inputDevices.unregisterInputDeviceListener(inputListener)
    super.invalidate()
  }

  override fun setAgentWork(work: String): Boolean {
    SessionService.setWork(reactApplicationContext, parseAgentWork(work))
    return true
  }

  override fun takeNotificationAction(): String? = AgentNotifications.take()

  override fun lastExit(): String? {
    val ctx = reactApplicationContext
    // Newest first. Only the app's own process: a web view renderer's end says nothing about the app.
    val exit =
      ctx.getSystemService(ActivityManager::class.java)
        .getHistoricalProcessExitReasons(null, 0, 16)
        .firstOrNull { it.processName == ctx.packageName } ?: return null
    val reason =
      when (exit.reason) {
        ApplicationExitInfo.REASON_LOW_MEMORY -> "lowMemory"
        ApplicationExitInfo.REASON_USER_REQUESTED -> "userRequested"
        ApplicationExitInfo.REASON_USER_STOPPED -> "userStopped"
        ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> "crash"
        ApplicationExitInfo.REASON_ANR -> "anr"
        ApplicationExitInfo.REASON_SIGNALED -> "signaled"
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "excessiveResource"
        ApplicationExitInfo.REASON_PACKAGE_UPDATED -> "packageUpdated"
        else -> "other"
      }
    return JSONObject().put("reason", reason).put("at", exit.timestamp).toString()
  }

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

  override fun openExternal(url: String, inApp: Boolean, promise: Promise) {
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
      val uri = Uri.parse(url)
      if (inApp && uri.scheme?.lowercase() in setOf("http", "https")) {
        // Without a Custom Tabs browser this is a plain VIEW intent to the default browser.
        CustomTabsIntent.Builder().setShowTitle(true).build().launchUrl(activity, uri)
      } else {
        activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
      }
      promise.resolve(null)
    } catch (err: Exception) {
      promise.reject("OPEN_FAILED", err.message, err)
    }
  }

  override fun secretGet(extensionId: String, key: String, promise: Promise) =
    settleSecret(promise) { ExtensionSecrets.get(reactApplicationContext, extensionId, key) }

  override fun secretSet(extensionId: String, key: String, value: String, promise: Promise) =
    settleSecret(promise) { ExtensionSecrets.set(reactApplicationContext, extensionId, key, value) }

  override fun secretDelete(extensionId: String, key: String, promise: Promise) =
    settleSecret(promise) { ExtensionSecrets.delete(reactApplicationContext, extensionId, key) }

  override fun secretKeys(extensionId: String, promise: Promise) =
    settleSecret(promise) {
      Arguments.createArray().also { array ->
        ExtensionSecrets.keys(reactApplicationContext, extensionId).forEach { array.pushString(it) }
      }
    }

  // Only the exception class name goes out: the message could hold secret data.
  private fun settleSecret(promise: Promise, work: () -> Any?) {
    try {
      promise.resolve(work().takeIf { it !is Unit })
    } catch (err: Exception) {
      promise.reject("SECRET_FAILED", err.javaClass.simpleName)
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

  override fun registerWebview(handle: String, html: String, roots: ReadableArray): Boolean {
    WebviewRegistry.put(handle, WebviewRegistry.Entry(html, List(roots.size()) { roots.getString(it) ?: "" }))
    return true
  }

  override fun unregisterWebview(handle: String): Boolean {
    WebviewRegistry.remove(handle)
    return true
  }

  override fun registerPage(host: String, root: String, file: String, html: String, scripts: Boolean): Boolean {
    PreviewPages.put(host, PreviewPages.Page(root, file, html, scripts))
    return true
  }

  override fun unregisterPage(host: String): Boolean {
    PreviewPages.remove(host)
    return true
  }

  override fun pageStamp(host: String): String = PreviewPages.stamp(host)

  override fun capabilities(): WritableMap =
    Arguments.createMap().apply {
      putBoolean("loader", BuildConfig.LOADER)
      putString("abi", Build.SUPPORTED_ABIS[0])
    }

  override fun installUpdate(url: String, sha256: String, promise: Promise) {
    val ctx = reactApplicationContext
    // The download is about 120 MB: never on the UI thread.
    Thread { FlavorSupport.installUpdate(ctx, url, sha256, promise) }.start()
  }

  override fun moveTaskToBack() {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread { activity.moveTaskToBack(true) }
  }

  override fun showKeyboard() {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread {
      val view = activity.currentFocus ?: return@runOnUiThread
      view.requestFocus()
      activity.getSystemService(InputMethodManager::class.java)?.showSoftInput(view, 0)
    }
  }

  override fun hideKeyboard() {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread {
      val view = activity.currentFocus ?: activity.window.decorView
      activity.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(view.windowToken, 0)
    }
  }

  override fun inputKeyboards(): WritableArray {
    val list = Arguments.createArray()
    // Ids grow as devices connect, so the newest keyboard comes last.
    inputDevices.inputDeviceIds.sorted().forEach { id ->
      val device = inputDevices.getInputDevice(id) ?: return@forEach
      list.pushMap(
        Arguments.createMap().apply {
          putString("name", device.name)
          putBoolean("external", device.isExternal)
          putBoolean("isVirtual", device.isVirtual)
          putBoolean("letters", device.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC)
        },
      )
    }
    return list
  }

  override fun setLightNavigationBar(light: Boolean) {
    val activity = reactApplicationContext.currentActivity ?: return
    activity.runOnUiThread {
      WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        .isAppearanceLightNavigationBars = light
    }
  }

  override fun setStartColor(color: String) {
    reactApplicationContext.currentActivity?.let { StartColor.save(it, color) }
  }

  override fun haptic(kind: String) {
    val activity = reactApplicationContext.currentActivity ?: return
    val constant = when (kind) {
      "confirm" -> HapticFeedbackConstants.CONFIRM
      "reject" -> HapticFeedbackConstants.REJECT
      else -> HapticFeedbackConstants.LONG_PRESS
    }
    activity.runOnUiThread { activity.window.decorView.performHapticFeedback(constant) }
  }

  companion object {
    const val NAME = NativeBRCoreAppSpec.NAME
  }

  override fun deviceCheck(): WritableMap {
    val ctx = reactApplicationContext
    val row = Arguments.createMap()
    row.putInt("sdk", Build.VERSION.SDK_INT)
    row.putString("manufacturer", Build.MANUFACTURER.lowercase())
    row.putBoolean("notifications", ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled())
    row.putBoolean(
      "batteryUnrestricted",
      ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName),
    )
    row.putBoolean("charging", SessionService.pluggedIn(ctx))
    return row
  }

  override fun openDeviceSetting(kind: String, promise: Promise) {
    val pkg = reactApplicationContext.packageName
    val appInfo = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg"))
    val intent =
      when (kind) {
        "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg)
        // HyperOS/MIUI keep their own Autostart list outside stock Settings.
        "autostart" ->
          Intent().setComponent(
            ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
          )
        "developer" -> Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
        "physicalKeyboard" -> Intent(Settings.ACTION_HARD_KEYBOARD_SETTINGS)
        // Battery: the app info screen holds both the stock and the HyperOS "Battery saver" option;
        // the direct exemption prompt needs a Play-restricted permission.
        else -> appInfo
      }
    val activity = reactApplicationContext.currentActivity
    try {
      start(activity, intent)
      promise.resolve(null)
    } catch (first: Exception) {
      // The app's info screen holds nothing about keyboards: the card that asked stays instead.
      if (kind == "physicalKeyboard") {
        promise.reject("NO_SETTINGS", first.message, first)
        return
      }
      try {
        start(activity, appInfo)
        promise.resolve(null)
      } catch (err: Exception) {
        promise.reject("NO_SETTINGS", err.message, err)
      }
    }
  }

  private fun start(activity: android.app.Activity?, intent: Intent) {
    if (activity != null) activity.startActivity(intent)
    else reactApplicationContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
