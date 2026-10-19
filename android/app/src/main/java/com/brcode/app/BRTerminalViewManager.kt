/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.view.KeyEvent
import android.view.MotionEvent
import android.view.inputmethod.InputMethodManager
import com.facebook.react.module.annotations.ReactModule
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewManagerDelegate
import com.facebook.react.viewmanagers.BRTerminalViewManagerDelegate
import com.facebook.react.viewmanagers.BRTerminalViewManagerInterface
import com.termux.terminal.TermBridge
import com.termux.terminal.TerminalSession
import com.termux.view.TerminalView
import com.termux.view.TerminalViewClient

/** Fabric host for Termux's TerminalView, attached to a NativeBRCorePty session by id (T1). */
@ReactModule(name = BRTerminalViewManager.NAME)
class BRTerminalViewManager :
  SimpleViewManager<TerminalView>(), BRTerminalViewManagerInterface<TerminalView> {
  private val delegate = BRTerminalViewManagerDelegate(this)

  override fun getDelegate(): ViewManagerDelegate<TerminalView> = delegate

  override fun getName() = NAME

  override fun createViewInstance(context: ThemedReactContext): TerminalView {
    val view = TerminalView(context, null)
    val client = Client(view)
    view.tag = client
    view.setTerminalViewClient(client)
    view.setTextSize(client.fontPx())
    view.isFocusable = true
    view.isFocusableInTouchMode = true
    view.keepScreenOn = true
    return view
  }

  override fun setSessionId(view: TerminalView, value: String?) {
    val client = view.tag as Client
    client.bridge?.view = null
    val session = value?.let { NativeBRCorePtyModule.sessions[it] }
    val bridge = session?.attach(view.context)
    client.bridge = bridge
    if (bridge != null) {
      bridge.view = view
      view.attachSession(bridge.session)
      view.onScreenUpdated()
    }
  }

  override fun onDropViewInstance(view: TerminalView) {
    (view.tag as? Client)?.bridge?.view = null
    super.onDropViewInstance(view)
  }

  /** TerminalViewClient: tap shows the soft keyboard, pinch changes the font size. */
  private class Client(private val view: TerminalView) : TerminalViewClient {
    var bridge: TermBridge? = null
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
      view.context.getSystemService(InputMethodManager::class.java)?.showSoftInput(view, 0)
    }

    override fun shouldBackButtonBeMappedToEscape() = false

    override fun shouldEnforceCharBasedInput() = false

    override fun shouldUseCtrlSpaceWorkaround() = false

    override fun isTerminalViewSelected() = true

    override fun copyModeChanged(copyMode: Boolean) {}

    override fun onKeyDown(keyCode: Int, e: KeyEvent, session: TerminalSession) = false

    override fun onKeyUp(keyCode: Int, e: KeyEvent) = false

    override fun onLongPress(event: MotionEvent) = false

    // ponytail: the ExtraKeys sticky Ctrl does not reach the native view yet; a `ctrlArmed`
    // prop plus a consumed event would wire it.
    override fun readControlKey() = false

    override fun readAltKey() = false

    override fun readShiftKey() = false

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

  companion object {
    const val NAME = "BRTerminalView"
    private const val DEFAULT_FONT_DP = 13
    private const val MIN_FONT_DP = 8
    private const val MAX_FONT_DP = 28
  }
}
