/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.content.Context
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.InputMethodManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.views.view.ReactViewGroup
import com.facebook.react.views.view.ReactViewManager

/** Chinese, Japanese and Korean are composed by the input method from the physical keys, so it keeps them. */
internal fun composes(languageTag: String): Boolean =
  languageTag.split('-', '_')[0].lowercase() in setOf("zh", "ja", "ko")

/** Arrows and Escape open no keyboard, and Android moves the focus or goes back with them after this stage. */
private val LEFT_TO_ANDROID =
  setOf(
    KeyEvent.KEYCODE_DPAD_UP,
    KeyEvent.KEYCODE_DPAD_DOWN,
    KeyEvent.KEYCODE_DPAD_LEFT,
    KeyEvent.KEYCODE_DPAD_RIGHT,
    KeyEvent.KEYCODE_ESCAPE,
  )

internal fun keyGateTakes(physical: Boolean, system: Boolean, keyCode: Int, languageTag: String): Boolean =
  physical && !system && keyCode !in LEFT_TO_ANDROID && !composes(languageTag)

/**
 * The input method opens by itself for the keys of a physical keyboard. While `active`, they go to the
 * views without passing through it.
 */
class BRKeyGateView(context: Context) : ReactViewGroup(context) {
  var active = false

  override fun dispatchKeyEventPreIme(event: KeyEvent): Boolean {
    // A child such as the terminal takes its keys at this stage.
    if (super.dispatchKeyEventPreIme(event)) return true
    if (!active || !takes(event)) return false
    val root = rootView
    val down = event.action == KeyEvent.ACTION_DOWN
    if (root.dispatchKeyEvent(event)) return true
    // What Android does after this stage for a key nobody handled: copy and paste of a text field, and Tab.
    if (down && event.isCtrlPressed && root.dispatchKeyShortcutEvent(event)) return true
    if (down && event.keyCode == KeyEvent.KEYCODE_TAB) {
      val direction = if (event.isShiftPressed) View.FOCUS_BACKWARD else View.FOCUS_FORWARD
      // From touch: this stage comes before Android leaves touch mode for a Tab, where buttons take no focus.
      root.findFocus()?.focusSearch(direction)?.requestFocusFromTouch()
    }
    return true
  }

  private fun takes(event: KeyEvent): Boolean {
    val device = event.device ?: return false
    val subtype = context.getSystemService(InputMethodManager::class.java)?.currentInputMethodSubtype
    @Suppress("DEPRECATION")
    val language = subtype?.let { it.languageTag.ifEmpty { it.locale } } ?: ""
    val physical =
      device.isExternal && !device.isVirtual && device.keyboardType == android.view.InputDevice.KEYBOARD_TYPE_ALPHABETIC
    return keyGateTakes(physical, event.isSystem, event.keyCode, language)
  }
}

class BRKeyGateManager : ReactViewManager() {
  override fun getName() = "BRKeyGate"

  public override fun createViewInstance(context: ThemedReactContext): ReactViewGroup = BRKeyGateView(context)

  @ReactProp(name = "active")
  fun setActive(view: ReactViewGroup, active: Boolean) {
    (view as BRKeyGateView).active = active
  }
}
