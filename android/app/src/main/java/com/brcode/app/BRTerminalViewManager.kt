/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.annotation.SuppressLint
import android.graphics.Color
import android.view.GestureDetector
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.inputmethod.InputMethodManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.UIManagerHelper
import com.facebook.react.uimanager.ViewManagerDelegate
import com.facebook.react.uimanager.events.Event
import com.facebook.react.viewmanagers.BRTerminalViewManagerDelegate
import com.facebook.react.viewmanagers.BRTerminalViewManagerInterface
import com.termux.terminal.KeyHandler
import com.termux.terminal.TermBridge
import com.termux.terminal.TerminalSession
import com.termux.view.TerminalView
import com.termux.view.TerminalViewClient
import java.util.WeakHashMap

/** Fabric host for Termux's TerminalView, attached to a NativeBRCorePty session by id (T1). */
@ReactModule(name = BRTerminalViewManager.NAME)
class BRTerminalViewManager :
  SimpleViewManager<TerminalView>(), BRTerminalViewManagerInterface<TerminalView> {
  private val delegate = BRTerminalViewManagerDelegate(this)

  // Not view.tag: React Native stores the testID there.
  private val clients = WeakHashMap<TerminalView, Client>()

  private fun client(view: TerminalView) = clients.getValue(view)

  override fun getDelegate(): ViewManagerDelegate<TerminalView> = delegate

  override fun getName() = NAME

  // The listener returns false: Termux still handles every touch, and keeps the click behaviour.
  @SuppressLint("ClickableViewAccessibility")
  override fun createViewInstance(context: ThemedReactContext): TerminalView {
    val view = TerminalView(context, null)
    val client = Client(view)
    clients[view] = client
    view.setTerminalViewClient(client)
    // Termux's client has no double-tap callback.
    val doubleTap =
      GestureDetector(
        context,
        object : GestureDetector.SimpleOnGestureListener() {
          override fun onDoubleTap(e: MotionEvent): Boolean {
            if (!client.singleTapOpens) {
              client.requestKeyboard()
            }
            return false
          }

          override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            if (!client.singleTapOpens) {
              client.tapHint(e)
            }
            return false
          }
        },
      )
    view.setOnTouchListener { _, event ->
      doubleTap.onTouchEvent(event)
      false
    }
    view.setTextSize(client.fontPx())
    view.isFocusable = true
    view.isFocusableInTouchMode = true
    view.keepScreenOn = true
    // React Native wraps this listener, so it stays after its own focus events are attached.
    view.setOnFocusChangeListener { _, focused ->
      client.focusReported = focused
      UIManagerHelper.getEventDispatcherForReactTag(context, view.id)
        ?.dispatchEvent(FocusChangeEvent(UIManagerHelper.getSurfaceId(view), view.id, focused))
    }
    return view
  }

  override fun setSessionId(view: TerminalView, value: String?) {
    val client = client(view)
    client.bridge?.views?.remove(view)
    val session = value?.let { NativeBRCorePtyModule.sessions[it] }
    val bridge = session?.attach(view.context)
    client.bridge = bridge
    if (bridge != null) {
      bridge.views.add(view)
      bridge.describeScreen = BuildConfig.DEBUG
      client.palette?.let(bridge::usePalette)
      view.attachSession(bridge.session)
      view.onScreenUpdated()
      if (bridge.describeScreen) {
        bridge.describeNow.run()
      }
    } else {
      // No session: the previous shell must not stay on screen or take keys.
      view.mTermSession = null
      view.mEmulator = null
      view.contentDescription = null
      view.invalidate()
    }
  }

  /** A closed panel keeps the view mounted at zero height; it must not keep the keyboard. */
  override fun setEditable(view: TerminalView, value: Boolean) {
    if (!value) {
      hideKeyboard(view)
    }
    view.isFocusable = value
    view.isFocusableInTouchMode = value
  }

  private fun hideKeyboard(view: TerminalView) {
    if (view.hasFocus()) {
      view.context.getSystemService(InputMethodManager::class.java)
        ?.hideSoftInputFromWindow(view.windowToken, 0)
      view.clearFocus()
    }
  }

  override fun setPalette(view: TerminalView, value: String?) {
    val palette = value?.split(',')?.takeIf { it.size == TermBridge.PALETTE_SIZE } ?: return
    val client = client(view)
    client.palette = palette
    client.bridge?.usePalette(palette)
    view.setBackgroundColor(Color.parseColor(palette[1]))
  }

  override fun setCtrlArmed(view: TerminalView, value: Boolean) {
    client(view).ctrlArmed = value
  }

  override fun setAltArmed(view: TerminalView, value: Boolean) {
    client(view).altArmed = value
  }

  override fun setShiftArmed(view: TerminalView, value: Boolean) {
    client(view).shiftArmed = value
  }

  override fun setLockedMods(view: TerminalView, value: Int) {
    client(view).lockedMods = value
  }

  /** handleKeyCode applies application cursor mode; it has no code for letters, which are typed instead. */
  override fun sendKey(view: TerminalView, keyCode: Int, mods: Int) {
    if (view.currentSession == null) {
      return
    }
    val ctrl = mods and MOD_CTRL != 0
    val alt = mods and MOD_ALT != 0
    val shift = mods and MOD_SHIFT != 0
    val keyMod =
      (if (ctrl) KeyHandler.KEYMOD_CTRL else 0) or
        (if (alt) KeyHandler.KEYMOD_ALT else 0) or
        (if (shift) KeyHandler.KEYMOD_SHIFT else 0)
    if (!view.handleKeyCode(keyCode, keyMod)) {
      val char =
        KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD)
          .get(keyCode, if (shift) KeyEvent.META_SHIFT_ON else 0)
      if (char != 0) {
        view.inputCodePoint(char, ctrl, alt)
      }
    }
  }

  override fun openKeyboard(view: TerminalView) {
    client(view).requestKeyboard()
  }

  override fun setOpenOn(view: TerminalView, value: String?) {
    client(view).singleTapOpens = value == "singleTap"
  }

  override fun getExportedCustomDirectEventTypeConstants(): Map<String, Any> =
    mapOf(
      CtrlUsedEvent.NAME to mapOf("registrationName" to "onCtrlUsed"),
      OpenKeyboardEvent.NAME to mapOf("registrationName" to "onOpenKeyboard"),
      TapHintEvent.NAME to mapOf("registrationName" to "onTapHint"),
      FocusChangeEvent.NAME to mapOf("registrationName" to "onFocusChange"),
    )

  // A focus gained while the view was created has no React tag yet, so its event is lost: report it once the props land.
  override fun onAfterUpdateTransaction(view: TerminalView) {
    super.onAfterUpdateTransaction(view)
    val client = client(view)
    if (view.hasFocus() && !client.focusReported) {
      client.focusReported = true
      UIManagerHelper.getEventDispatcherForReactTag(view.context as ThemedReactContext, view.id)
        ?.dispatchEvent(FocusChangeEvent(UIManagerHelper.getSurfaceId(view), view.id, true))
    }
  }

  override fun onDropViewInstance(view: TerminalView) {
    hideKeyboard(view)
    clients.remove(view)?.bridge?.views?.remove(view)
    super.onDropViewInstance(view)
  }

  /** TerminalViewClient: a tap can ask for the soft keyboard, pinch changes the font size. */
  private class Client(private val view: TerminalView) : TerminalViewClient {
    var bridge: TermBridge? = null
    var ctrlArmed = false
    var focusReported = false
    var altArmed = false
    var shiftArmed = false
    var lockedMods = 0
    var palette: List<String>? = null
    var singleTapOpens = false
    private var fontDp = DEFAULT_FONT_DP

    fun fontPx(): Int = (fontDp * view.resources.displayMetrics.scaledDensity).toInt()

    override fun onScale(scale: Float): Float {
      if (scale in 0.9f..1.1f) {
        return scale
      }
      fontDp = (fontDp + if (scale > 1f) 1 else -1).coerceIn(MIN_FONT_DP, MAX_FONT_DP)
      view.setTextSize(fontPx())
      return 1f
    }

    override fun onSingleTapUp(e: MotionEvent) {
      if (singleTapOpens) {
        requestKeyboard()
      }
    }

    /** JS owns the keyboard: nothing here raises the IME. */
    fun requestKeyboard() {
      if (!view.isFocusable) {
        return
      }
      // Termux ignores a tap on a shell that has not drawn yet, so the view may not have the focus.
      view.requestFocus()
      UIManagerHelper.getEventDispatcherForReactTag(view.context as ThemedReactContext, view.id)
        ?.dispatchEvent(OpenKeyboardEvent(UIManagerHelper.getSurfaceId(view), view.id))
    }

    /** A single tap that left the keyboard down: JS shows the hint at the tap's window y (dp). */
    fun tapHint(e: MotionEvent) {
      val location = IntArray(2)
      view.getLocationInWindow(location)
      val y = (location[1] + e.y) / view.resources.displayMetrics.density
      UIManagerHelper.getEventDispatcherForReactTag(view.context as ThemedReactContext, view.id)
        ?.dispatchEvent(TapHintEvent(UIManagerHelper.getSurfaceId(view), view.id, y))
    }

    override fun shouldBackButtonBeMappedToEscape() = false

    override fun shouldEnforceCharBasedInput() = false

    override fun shouldUseCtrlSpaceWorkaround() = false

    override fun isTerminalViewSelected() = true

    override fun copyModeChanged(copyMode: Boolean) {}

    /** VS Code's paste in a Linux terminal; plain Ctrl+V belongs to the shell. */
    override fun onKeyDown(keyCode: Int, e: KeyEvent, session: TerminalSession): Boolean {
      val paste = keyCode == KeyEvent.KEYCODE_V && e.isCtrlPressed && e.isShiftPressed
      if (paste) {
        bridge?.onPasteTextFromClipboard(session)
      }
      return paste
    }

    override fun onKeyUp(keyCode: Int, e: KeyEvent) = false

    override fun onLongPress(event: MotionEvent) = false

    /** Termux reads these once per typed key; an armed modifier applies to that key, then JS disarms it. */
    override fun readControlKey(): Boolean {
      val on = ctrlArmed
      ctrlArmed = keep(on, MOD_CTRL)
      return on
    }

    override fun readAltKey(): Boolean {
      val on = altArmed
      altArmed = keep(on, MOD_ALT)
      return on
    }

    override fun readShiftKey(): Boolean {
      val on = shiftArmed
      shiftArmed = keep(on, MOD_SHIFT)
      return on
    }

    /** Whether the modifier stays on after this read: only a locked one does. */
    private fun keep(on: Boolean, bit: Int): Boolean {
      val locked = lockedMods and bit != 0
      if (on && !locked) {
        UIManagerHelper.getEventDispatcherForReactTag(view.context as ThemedReactContext, view.id)
          ?.dispatchEvent(CtrlUsedEvent(UIManagerHelper.getSurfaceId(view), view.id))
      }
      return on && locked
    }

    override fun readFnKey() = false

    override fun onCodePoint(codePoint: Int, ctrlDown: Boolean, session: TerminalSession) = false

    override fun onEmulatorSet() {}

    override fun logError(tag: String, message: String) {
      android.util.Log.e(tag, message)
    }

    override fun logWarn(tag: String, message: String) {
      android.util.Log.w(tag, message)
    }

    override fun logInfo(tag: String, message: String) {}

    override fun logDebug(tag: String, message: String) {}

    override fun logVerbose(tag: String, message: String) {}

    override fun logStackTraceWithMessage(tag: String, message: String, e: Exception) {
      android.util.Log.e(tag, message, e)
    }

    override fun logStackTrace(tag: String, e: Exception) {
      android.util.Log.e(tag, "", e)
    }
  }

  private class CtrlUsedEvent(surfaceId: Int, viewId: Int) :
    Event<CtrlUsedEvent>(surfaceId, viewId) {
    override fun getEventName() = NAME

    override fun getEventData(): WritableMap = Arguments.createMap()

    companion object {
      const val NAME = "topCtrlUsed"
    }
  }

  private class OpenKeyboardEvent(surfaceId: Int, viewId: Int) :
    Event<OpenKeyboardEvent>(surfaceId, viewId) {
    override fun getEventName() = NAME

    override fun getEventData(): WritableMap = Arguments.createMap()

    companion object {
      const val NAME = "topOpenKeyboard"
    }
  }

  private class TapHintEvent(surfaceId: Int, viewId: Int, private val y: Float) :
    Event<TapHintEvent>(surfaceId, viewId) {
    override fun getEventName() = NAME

    override fun getEventData(): WritableMap = Arguments.createMap().apply { putDouble("y", y.toDouble()) }

    companion object {
      const val NAME = "topTapHint"
    }
  }

  private class FocusChangeEvent(surfaceId: Int, viewId: Int, private val focused: Boolean) :
    Event<FocusChangeEvent>(surfaceId, viewId) {
    override fun getEventName() = NAME

    override fun getEventData(): WritableMap = Arguments.createMap().apply { putBoolean("focused", focused) }

    companion object {
      const val NAME = "topFocusChange"
    }
  }

  companion object {
    const val NAME = "BRTerminalView"
    private const val MOD_CTRL = 1
    private const val MOD_ALT = 2
    private const val MOD_SHIFT = 4
    private const val DEFAULT_FONT_DP = 13
    private const val MIN_FONT_DP = 8
    private const val MAX_FONT_DP = 28
  }
}
