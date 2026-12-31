/*
 * Copyright (c) 2026 João Vitor Coelho
 * Licensed under the Business Source License 1.1 (BSL 1.1).
 * See LICENSE file in the project root for details.
 */
package com.brcode.app

import android.view.KeyEvent
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BRKeyGateTest {
  private fun takes(code: Int, language: String = "en-US", physical: Boolean = true, system: Boolean = false) =
    keyGateTakes(physical, system, code, language)

  @Test fun `letters, Tab and Shift of a physical keyboard skip the input method`() {
    listOf(KeyEvent.KEYCODE_A, KeyEvent.KEYCODE_TAB, KeyEvent.KEYCODE_SHIFT_LEFT).forEach { assertTrue(takes(it)) }
    assertTrue(takes(KeyEvent.KEYCODE_A, language = ""))
  }

  @Test fun `composing languages keep the input method`() {
    listOf("zh-CN", "ja_JP", "ko", "ZH").forEach { assertFalse(takes(KeyEvent.KEYCODE_A, language = it)) }
    // Konkani, not Korean.
    assertTrue(takes(KeyEvent.KEYCODE_A, language = "kok-IN"))
  }

  @Test fun `other devices, system keys, arrows and Escape go the usual way`() {
    assertFalse(takes(KeyEvent.KEYCODE_A, physical = false))
    assertFalse(takes(KeyEvent.KEYCODE_VOLUME_UP, system = true))
    assertFalse(takes(KeyEvent.KEYCODE_DPAD_LEFT))
    assertFalse(takes(KeyEvent.KEYCODE_ESCAPE))
  }
}
